// Copyright (C) 2024-2025 Guyutongxue
// Copyright (C) 2026 Piovium Labs
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as
// published by the Free Software Foundation, either version 3 of the
// License, or (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import console from "node:console";
import { inspect } from "node:util";
import type {
  Game as InternalGame,
  Notification,
  PlayerIO,
  RpcRequest,
  RpcResponse,
} from "@gi-tcg/core";
import {
  base64Decode,
  base64Encode,
  dispatchRpc,
  Notification as PbNotification,
  RpcRequest as PbRpcRequest,
  RpcResponse as PbRpcResponse,
  type RpcMethod,
} from "@gi-tcg/typings";
import { DomainError } from "../errors.ts";
import { TurnClock } from "./clock.ts";
import type {
  PlayerActionResponse,
  PlayerInfo,
  RoomConfig,
  RpcTimer,
  SSEInitialized,
  SSEPayload,
  SSERpc,
} from "./types.ts";

const KEEPALIVE_PING_INTERVAL_MS = 10 * 1000;
const RPC_GRACE_SECONDS = 2;
const MAX_SSE_QUEUE_SIZE = 256;
const MAX_LISTENERS_PER_SESSION = 256;

const WAITING_FRAME = JSON.stringify({ type: "waiting" } satisfies SSEPayload);
const PING_FRAME = JSON.stringify({ type: "ping" } satisfies SSEPayload);
const CLOSED_FRAME = JSON.stringify({ type: "closed" } satisfies SSEPayload);
const EMPTY_RPC_FRAME = JSON.stringify({
  type: "rpc",
  data: null,
} satisfies SSEPayload);
const EMPTY_OPP_RPC_FRAME = JSON.stringify({
  type: "oppRpc",
  oppTimer: null,
} satisfies SSEPayload);

interface AcceptedRpc {
  readonly id: number;
  readonly payload: string;
}

type RpcOutcome =
  | {
      readonly kind: "answered";
      readonly response: RpcResponse;
      readonly accepted: AcceptedRpc;
    }
  | { readonly kind: "timed_out" }
  | { readonly kind: "aborted" };

type RpcSlot =
  | { readonly kind: "idle"; readonly lastAccepted: AcceptedRpc | null }
  | {
      readonly kind: "pending";
      readonly id: number;
      readonly request: RpcRequest;
      readonly deadlineMs: number;
      readonly totalTimeout: number;
      readonly lastAccepted: AcceptedRpc | null;
      readonly settle: (outcome: RpcOutcome) => void;
    };

type PendingRpc = Extract<RpcSlot, { readonly kind: "pending" }>;

type SessionState =
  | { readonly kind: "waiting" }
  | {
      readonly kind: "active";
      readonly who: 0 | 1;
      readonly game: InternalGame;
      readonly opp: PlayerSession;
      readonly clock: TurnClock;
      readonly roomSignal: AbortSignal;
      rpc: RpcSlot;
      contiguousTimeouts: number;
    }
  | { readonly kind: "closed"; readonly lastAccepted: AcceptedRpc | null };

function parseRpcResponse(
  encoded: string,
  expectedCase: RpcMethod | undefined,
): RpcResponse {
  let decoded: RpcResponse;
  try {
    decoded = PbRpcResponse.decode(base64Decode(encoded));
  } catch {
    throw new DomainError("bad_request", "Invalid RPC response");
  }
  if (!decoded.response || decoded.response.$case !== expectedCase) {
    throw new DomainError("bad_request", "Invalid RPC response");
  }
  return decoded;
}

type ChannelWaitResult =
  | { readonly kind: "frame"; readonly frame: string }
  | { readonly kind: "keepalive" }
  | { readonly kind: "ended" };

/**
 * Bounded single-consumer FIFO channel for SSE backpressure.
 * Overflow marks the channel permanently overflowed so the stream closes without CLOSED_FRAME,
 * letting the client reconnect and synchronize via a fresh snapshot.
 */
class BoundedFrameChannel {
  private readonly capacity: number;
  private readonly queue: string[] = [];
  private head = 0;
  private overflowed = false;
  private wakeup: (() => void) | null = null;

  constructor(capacity: number) {
    this.capacity = capacity;
  }

  get isOverflowed(): boolean {
    return this.overflowed;
  }

  readonly push = (frame: string): void => {
    if (this.overflowed) {
      return;
    }
    if (this.queue.length - this.head >= this.capacity) {
      this.overflowed = true;
      this.queue.length = 0;
      this.head = 0;
      this.wake();
      return;
    }
    this.queue.push(frame);
    this.wake();
  };

  readonly wake = (): void => {
    this.wakeup?.();
    this.wakeup = null;
  };

  drainBuffered(): string | null {
    if (this.overflowed || this.head >= this.queue.length) {
      if (this.head > 0) {
        this.queue.length = 0;
        this.head = 0;
      }
      return null;
    }
    const frame = this.queue[this.head++]!;
    if (this.head === this.queue.length) {
      this.queue.length = 0;
      this.head = 0;
    }
    return frame;
  }

  async waitNext(
    keepaliveMs: number,
    shouldPing: () => boolean,
  ): Promise<ChannelWaitResult> {
    const buffered = this.drainBuffered();
    if (buffered !== null) {
      return { kind: "frame", frame: buffered };
    }
    if (this.overflowed) {
      return { kind: "ended" };
    }

    const timedOut = await new Promise<boolean>((resolve) => {
      const pingTimer = setTimeout(() => {
        this.wakeup = null;
        resolve(true);
      }, keepaliveMs);
      this.wakeup = () => {
        clearTimeout(pingTimer);
        resolve(false);
      };
    });

    const next = this.drainBuffered();
    if (next !== null) {
      return { kind: "frame", frame: next };
    }
    if (this.overflowed) {
      return { kind: "ended" };
    }
    if (timedOut && shouldPing()) {
      return { kind: "keepalive" };
    }
    return { kind: "ended" };
  }
}

export class PlayerSession implements PlayerIO {
  readonly info: PlayerInfo;
  private readonly listeners = new Set<(frame: string) => void>();

  private state: SessionState = { kind: "waiting" };
  private initializedFrame = WAITING_FRAME;
  private latestNotificationFrame: string | null = null;
  private latestErrorFrame: string | null = null;
  private nextRpcId = 0;

  constructor(info: PlayerInfo) {
    this.info = info;
  }

  resetRoundClock() {
    if (this.state.kind === "active") {
      this.state.clock.resetRound();
    }
  }

  private getLastAccepted(): AcceptedRpc | null {
    if (this.state.kind === "active") {
      return this.state.rpc.lastAccepted;
    }
    if (this.state.kind === "closed") {
      return this.state.lastAccepted;
    }
    return null;
  }

  private timerOf(pending: PendingRpc): RpcTimer {
    const current = Number.isFinite(pending.deadlineMs)
      ? Math.max(0, Math.ceil((pending.deadlineMs - performance.now()) / 1000))
      : Number.POSITIVE_INFINITY;
    return { current, total: pending.totalTimeout };
  }

  getTimer(): RpcTimer | null {
    if (this.state.kind !== "active" || this.state.rpc.kind !== "pending") {
      return null;
    }
    return this.timerOf(this.state.rpc);
  }

  hasListenerCapacity(): boolean {
    return this.listeners.size < MAX_LISTENERS_PER_SESSION;
  }

  private encodePendingRpc(
    pending: PendingRpc,
    timer = this.timerOf(pending),
  ): string {
    return JSON.stringify({
      type: "rpc",
      data: {
        id: pending.id,
        timer,
        request: base64Encode(PbRpcRequest.encode(pending.request).finish()),
      },
    } satisfies SSERpc);
  }

  private emit(payload: SSEPayload) {
    const frame = JSON.stringify(payload);
    this.emitFrame(frame);
    return frame;
  }

  private emitFrame(frame: string) {
    for (const listener of this.listeners) {
      listener(frame);
    }
  }

  private buildSnapshot(): string[] {
    const snapshot: string[] = [this.initializedFrame];
    if (this.latestNotificationFrame) {
      snapshot.push(this.latestNotificationFrame);
    }
    if (this.latestErrorFrame) {
      snapshot.push(this.latestErrorFrame);
    }
    const pendingRpc =
      this.state.kind === "active" && this.state.rpc.kind === "pending"
        ? this.state.rpc
        : null;
    snapshot.push(
      pendingRpc ? this.encodePendingRpc(pendingRpc) : EMPTY_RPC_FRAME,
    );
    const oppTimer =
      this.state.kind === "active" ? this.state.opp.getTimer() : null;
    snapshot.push(
      oppTimer
        ? JSON.stringify({ type: "oppRpc", oppTimer } satisfies SSEPayload)
        : EMPTY_OPP_RPC_FRAME,
    );
    return snapshot;
  }

  async *stream(
    roomSignal: AbortSignal,
    clientSignal: AbortSignal,
  ): AsyncGenerator<string> {
    if (clientSignal.aborted) {
      return;
    }

    // Capture the snapshot synchronously before yielding so live frames cannot slip through a gap.
    const snapshot = this.buildSnapshot();

    // Emit the terminal closed frame only on room end so clients stop reconnecting permanently.
    if (roomSignal.aborted || this.isClosed) {
      for (const frame of snapshot) {
        if (clientSignal.aborted) {
          return;
        }
        yield frame;
      }
      if (!clientSignal.aborted) {
        yield CLOSED_FRAME;
      }
      return;
    }

    if (!this.hasListenerCapacity()) {
      throw new DomainError(
        "service_unavailable",
        "Too many listeners for this room",
      );
    }

    const channel = new BoundedFrameChannel(MAX_SSE_QUEUE_SIZE);
    const combinedSignal = AbortSignal.any([roomSignal, clientSignal]);
    // Register live listener synchronously with snapshot capture to guarantee zero missed frames.
    this.listeners.add(channel.push);
    combinedSignal.addEventListener("abort", channel.wake, { once: true });

    try {
      for (const frame of snapshot) {
        if (clientSignal.aborted || channel.isOverflowed) {
          return;
        }
        yield frame;
      }

      while (!clientSignal.aborted && !channel.isOverflowed) {
        let buffered: string | null;
        while ((buffered = channel.drainBuffered()) !== null) {
          if (clientSignal.aborted || channel.isOverflowed) {
            return;
          }
          yield buffered;
        }

        if (clientSignal.aborted || channel.isOverflowed) {
          return;
        }
        if (roomSignal.aborted || this.isClosed) {
          yield CLOSED_FRAME;
          return;
        }

        const step = await channel.waitNext(
          KEEPALIVE_PING_INTERVAL_MS,
          () => !combinedSignal.aborted,
        );
        if (clientSignal.aborted || channel.isOverflowed) {
          return;
        }
        if (step.kind === "frame") {
          yield step.frame;
        } else if (step.kind === "keepalive") {
          yield PING_FRAME;
        }
      }
    } finally {
      this.listeners.delete(channel.push);
      combinedSignal.removeEventListener("abort", channel.wake);
    }
  }

  notify(notification: Notification) {
    this.latestNotificationFrame = this.emit({
      type: "notification",
      data: base64Encode(PbNotification.encode(notification).finish()),
    });
    if (this.state.kind === "active") {
      this.state.clock.addMutationBonus(notification.mutation.length);
    }
  }

  sendOppRpc(oppTimer: RpcTimer | null) {
    if (oppTimer === null) {
      this.emitFrame(EMPTY_OPP_RPC_FRAME);
      return;
    }
    this.emit({ type: "oppRpc", oppTimer });
  }

  receiveResponse(response: PlayerActionResponse) {
    const lastAccepted = this.getLastAccepted();
    if (
      lastAccepted !== null &&
      lastAccepted.id === response.id &&
      lastAccepted.payload === response.response
    ) {
      return;
    }
    if (this.state.kind !== "active" || this.state.rpc.kind !== "pending") {
      throw new DomainError("not_found", "No rpc now");
    }
    const { rpc } = this.state;
    if (rpc.id !== response.id) {
      console.error(rpc, response);
      throw new DomainError("not_found", "Rpc id not match");
    }
    const decoded = parseRpcResponse(
      response.response,
      rpc.request.request?.$case,
    );
    rpc.settle({
      kind: "answered",
      response: decoded,
      accepted: { id: response.id, payload: response.response },
    });
  }

  private handleTimeout(
    activeState: Extract<SessionState, { readonly kind: "active" }>,
    request: RpcRequest,
  ): Promise<RpcResponse> {
    activeState.contiguousTimeouts++;
    if (this.info.isGuest && activeState.contiguousTimeouts >= 3) {
      activeState.game.giveUp(activeState.who);
      throw new Error("Give up actions due to too many timeout of guest");
    }
    return defaultTimeoutResponse(request);
  }

  async rpc(request: RpcRequest): Promise<RpcResponse> {
    if (this.state.kind !== "active" || this.state.roomSignal.aborted) {
      throw new Error("Room terminated");
    }
    const activeState = this.state;
    if (activeState.rpc.kind !== "idle") {
      throw new DomainError("conflict", "Concurrent RPC is not supported");
    }
    const id = this.nextRpcId++;
    const prevLastAccepted = activeState.rpc.lastAccepted;
    const turn = activeState.clock.beginTurn(request.request?.$case);
    const deadlineMs = Number.isFinite(turn.timeoutSeconds)
      ? performance.now() + turn.timeoutSeconds * 1000
      : Number.POSITIVE_INFINITY;
    const rpcAbort = new AbortController();

    return await new Promise<RpcResponse>((resolve, reject) => {
      let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

      const settle = (outcome: RpcOutcome) => {
        // Linearly consume the pending RPC slot before resolving or invoking turn/game callbacks.
        if (activeState.rpc.kind !== "pending" || activeState.rpc.id !== id) {
          return;
        }
        activeState.rpc = {
          kind: "idle",
          lastAccepted:
            outcome.kind === "answered" ? outcome.accepted : prevLastAccepted,
        };
        clearTimeout(timeoutHandle);
        rpcAbort.abort();
        this.emitFrame(EMPTY_RPC_FRAME);
        activeState.opp.sendOppRpc(null);

        switch (outcome.kind) {
          case "answered": {
            const remaining = Number.isFinite(deadlineMs)
              ? Math.ceil((deadlineMs - performance.now()) / 1000)
              : Number.POSITIVE_INFINITY;
            turn.finish(remaining);
            activeState.contiguousTimeouts = 0;
            resolve(outcome.response);
            break;
          }
          case "timed_out": {
            turn.finish(0);
            Promise.try(() => this.handleTimeout(activeState, request)).then(
              resolve,
              reject,
            );
            break;
          }
          case "aborted": {
            reject(new Error("Room terminated"));
            break;
          }
        }
      };

      const pending: PendingRpc = {
        kind: "pending",
        id,
        request,
        deadlineMs,
        totalTimeout: turn.totalSeconds,
        lastAccepted: prevLastAccepted,
        settle,
      };
      activeState.rpc = pending;

      const timer = this.timerOf(pending);
      this.emitFrame(this.encodePendingRpc(pending, timer));
      activeState.opp.sendOppRpc(timer);

      if (Number.isFinite(turn.timeoutSeconds)) {
        timeoutHandle = setTimeout(
          () => settle({ kind: "timed_out" }),
          Math.max(0, (turn.timeoutSeconds + RPC_GRACE_SECONDS) * 1000),
        );
      }

      activeState.roomSignal.addEventListener(
        "abort",
        () => settle({ kind: "aborted" }),
        { once: true, signal: rpcAbort.signal },
      );
    });
  }

  onError(error: unknown) {
    this.latestErrorFrame = this.emit({
      type: "error",
      message: inspect(error),
    });
  }

  bind(
    who: 0 | 1,
    game: InternalGame,
    opp: PlayerSession,
    config: RoomConfig,
    roomSignal: AbortSignal,
  ) {
    if (this.state.kind !== "waiting") {
      return;
    }
    const initialized: SSEInitialized = {
      type: "initialized",
      profile: config.profile,
      who,
      config,
      myPlayerInfo: this.info,
      oppPlayerInfo: opp.info,
    };
    this.state = {
      kind: "active",
      who,
      game,
      opp,
      clock: new TurnClock(config),
      roomSignal,
      rpc: { kind: "idle", lastAccepted: null },
      contiguousTimeouts: 0,
    };
    this.initializedFrame = this.emit(initialized);
  }

  private get isClosed() {
    return this.state.kind === "closed";
  }

  close() {
    const lastAccepted = this.getLastAccepted();
    if (this.state.kind === "active" && this.state.rpc.kind === "pending") {
      this.state.rpc.settle({ kind: "aborted" });
    }
    this.state = { kind: "closed", lastAccepted };
    this.listeners.clear();
  }
}

function defaultTimeoutResponse(request: RpcRequest): Promise<RpcResponse> {
  return dispatchRpc({
    action: async ({ action }) => ({
      chosenActionIndex: action.findIndex(
        (candidate) => candidate.action?.$case === "declareEnd",
      ),
      usedDice: [],
    }),
    chooseActive: async ({ candidateIds }) => ({
      activeCharacterId: candidateIds[0]!,
    }),
    rerollDice: async () => ({
      diceToReroll: [],
    }),
    switchHands: async () => ({
      removedHandIds: [],
    }),
    selectOption: async () => ({
      selectedIndex: 0,
    }),
    selectCard: async ({ candidateDefinitionIds }) => ({
      selectedDefinitionId: candidateDefinitionIds[0]!,
    }),
  })(request);
}

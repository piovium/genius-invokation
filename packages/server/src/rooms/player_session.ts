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

export interface SessionClock {
  now(): number;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface SseFrame {
  readonly id: string;
  readonly data: string;
}

const SYSTEM_CLOCK: SessionClock = {
  now: () => performance.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) =>
    clearTimeout(handle as ReturnType<typeof setTimeout>),
};

interface SessionListener {
  push(frame: SseFrame): void;
  pushOppRpc(frame: SseFrame): void;
}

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

export class PlayerSession implements PlayerIO {
  readonly info: PlayerInfo;
  private readonly sessionClock: SessionClock;
  private readonly listeners = new Set<SessionListener>();

  private state: SessionState = { kind: "waiting" };
  private nextSeq = 0;
  private initializedFrame = this.makeFrame(WAITING_FRAME);
  private latestNotificationFrame: SseFrame | null = null;
  private latestErrorFrame: SseFrame | null = null;
  private nextRpcId = 0;

  constructor(info: PlayerInfo, sessionClock: SessionClock = SYSTEM_CLOCK) {
    this.info = info;
    this.sessionClock = sessionClock;
  }

  private makeFrame(data: string): SseFrame {
    return { id: String(++this.nextSeq), data };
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
      ? Math.max(
          0,
          Math.ceil((pending.deadlineMs - this.sessionClock.now()) / 1000),
        )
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

  private emit(payload: SSEPayload): SseFrame {
    return this.emitFrame(JSON.stringify(payload));
  }

  private emitFrame(data: string): SseFrame {
    const frame = this.makeFrame(data);
    for (const listener of this.listeners) {
      listener.push(frame);
    }
    return frame;
  }

  private buildSnapshot(): SseFrame[] {
    const snapshot: SseFrame[] = [this.initializedFrame];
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
      this.makeFrame(
        pendingRpc ? this.encodePendingRpc(pendingRpc) : EMPTY_RPC_FRAME,
      ),
    );
    const oppTimer =
      this.state.kind === "active" ? this.state.opp.getTimer() : null;
    snapshot.push(
      this.makeFrame(
        oppTimer
          ? JSON.stringify({ type: "oppRpc", oppTimer } satisfies SSEPayload)
          : EMPTY_OPP_RPC_FRAME,
      ),
    );
    return snapshot;
  }

  async *stream(
    roomSignal: AbortSignal,
    clientSignal: AbortSignal,
  ): AsyncGenerator<SseFrame> {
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
        yield this.makeFrame(CLOSED_FRAME);
      }
      return;
    }

    if (!this.hasListenerCapacity()) {
      throw new DomainError(
        "service_unavailable",
        "Too many listeners for this room",
      );
    }

    const queue: SseFrame[] = [];
    let head = 0;
    let pendingOppRpc: SseFrame | null = null;
    let overflowed = false;
    let wakeup: (() => void) | null = null;
    const wake = () => {
      wakeup?.();
      wakeup = null;
    };
    const listener: SessionListener = {
      push(frame) {
        if (overflowed) {
          return;
        }
        if (queue.length - head >= MAX_SSE_QUEUE_SIZE) {
          overflowed = true;
          queue.length = 0;
          head = 0;
          pendingOppRpc = null;
          wake();
          return;
        }
        queue.push(frame);
        wake();
      },
      pushOppRpc(frame) {
        if (overflowed) {
          return;
        }
        pendingOppRpc = frame;
        wake();
      },
    };

    const combinedSignal = AbortSignal.any([roomSignal, clientSignal]);
    // Register live listener synchronously with snapshot capture so no frames slip through a gap.
    this.listeners.add(listener);
    combinedSignal.addEventListener("abort", wake, { once: true });

    // On queue overflow, close without CLOSED_FRAME so clients reconnect and resync.
    try {
      for (const frame of snapshot) {
        if (clientSignal.aborted || overflowed) {
          return;
        }
        yield frame;
      }

      while (!clientSignal.aborted && !overflowed) {
        while (head < queue.length) {
          if (clientSignal.aborted || overflowed) {
            return;
          }
          yield queue[head++]!;
        }
        queue.length = 0;
        head = 0;

        if (pendingOppRpc !== null) {
          if (clientSignal.aborted || overflowed) {
            return;
          }
          const oppFrame = pendingOppRpc;
          pendingOppRpc = null;
          yield oppFrame;
          continue;
        }

        if (clientSignal.aborted || overflowed) {
          return;
        }
        if (roomSignal.aborted || this.isClosed) {
          yield this.makeFrame(CLOSED_FRAME);
          return;
        }

        const timedOut = await new Promise<boolean>((resolve) => {
          const pingTimer = this.sessionClock.setTimeout(() => {
            wakeup = null;
            resolve(true);
          }, KEEPALIVE_PING_INTERVAL_MS);
          wakeup = () => {
            this.sessionClock.clearTimeout(pingTimer);
            resolve(false);
          };
        });
        if (
          timedOut &&
          !combinedSignal.aborted &&
          head === queue.length &&
          pendingOppRpc === null
        ) {
          yield { id: String(this.nextSeq), data: PING_FRAME };
        }
      }
    } finally {
      this.listeners.delete(listener);
      combinedSignal.removeEventListener("abort", wake);
      wake();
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
    const data =
      oppTimer === null
        ? EMPTY_OPP_RPC_FRAME
        : JSON.stringify({ type: "oppRpc", oppTimer } satisfies SSEPayload);
    const frame = this.makeFrame(data);
    for (const listener of this.listeners) {
      listener.pushOppRpc(frame);
    }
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
      ? this.sessionClock.now() + turn.timeoutSeconds * 1000
      : Number.POSITIVE_INFINITY;
    const rpcAbort = new AbortController();

    return await new Promise<RpcResponse>((resolve, reject) => {
      let timeoutHandle: unknown;

      const settle = (outcome: RpcOutcome) => {
        // Consume the pending slot before resolving or running turn/game callbacks.
        if (activeState.rpc.kind !== "pending" || activeState.rpc.id !== id) {
          return;
        }
        activeState.rpc = {
          kind: "idle",
          lastAccepted:
            outcome.kind === "answered" ? outcome.accepted : prevLastAccepted,
        };
        if (typeof timeoutHandle !== "undefined") {
          this.sessionClock.clearTimeout(timeoutHandle);
          timeoutHandle = undefined;
        }
        rpcAbort.abort();
        this.emitFrame(EMPTY_RPC_FRAME);
        activeState.opp.sendOppRpc(null);

        switch (outcome.kind) {
          case "answered": {
            const remaining = Number.isFinite(deadlineMs)
              ? Math.ceil((deadlineMs - this.sessionClock.now()) / 1000)
              : Number.POSITIVE_INFINITY;
            turn.finish(remaining);
            activeState.contiguousTimeouts = 0;
            resolve(outcome.response);
            break;
          }
          case "timed_out": {
            turn.timeout();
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
        timeoutHandle = this.sessionClock.setTimeout(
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
    action: async ({ action }) => {
      if (action.length === 0) {
        throw new Error("No actions available for timeout");
      }
      const declareEndIndex = action.findIndex(
        (candidate) => candidate.action?.$case === "declareEnd",
      );
      return {
        chosenActionIndex: declareEndIndex === -1 ? 0 : declareEndIndex,
        usedDice: [],
      };
    },
    chooseActive: async ({ candidateIds }) => {
      const activeCharacterId = candidateIds[0];
      if (typeof activeCharacterId === "undefined") {
        throw new Error("No active character candidates available for timeout");
      }
      return { activeCharacterId };
    },
    rerollDice: async () => ({
      diceToReroll: [],
    }),
    switchHands: async () => ({
      removedHandIds: [],
    }),
    selectOption: async () => ({
      selectedIndex: 0,
    }),
    selectCard: async ({ candidateDefinitionIds }) => {
      const selectedDefinitionId = candidateDefinitionIds[0];
      if (typeof selectedDefinitionId === "undefined") {
        throw new Error("No card candidates available for timeout");
      }
      return { selectedDefinitionId };
    },
  })(request);
}

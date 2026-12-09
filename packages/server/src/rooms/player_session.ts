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

interface ActiveRpc {
  readonly id: number;
  readonly request: RpcRequest;
  readonly deadlineMs: number;
  readonly totalTimeout: number;
  resolve(response: RpcResponse): void;
}

type SessionState =
  | { readonly kind: "waiting" }
  | {
      readonly kind: "active";
      readonly who: 0 | 1;
      readonly game: InternalGame;
      readonly opp: PlayerSession;
      readonly clock: TurnClock;
      readonly roomSignal: AbortSignal;
      activeRpc: ActiveRpc | null;
      contiguousTimeouts: number;
    }
  | { readonly kind: "closed" };

export class PlayerSession implements PlayerIO {
  readonly info: PlayerInfo;
  private readonly listeners = new Set<(frame: string) => void>();

  private state: SessionState = { kind: "waiting" };
  private initializedFrame = WAITING_FRAME;
  private latestNotificationFrame: string | null = null;
  private latestErrorFrame: string | null = null;
  private lastAcceptedRpc: {
    readonly id: number;
    readonly payload: string;
  } | null = null;
  private nextRpcId = 0;

  constructor(info: PlayerInfo) {
    this.info = info;
  }

  resetRoundClock() {
    if (this.state.kind === "active") {
      this.state.clock.resetRound();
    }
  }

  private timerOf(active: ActiveRpc): RpcTimer {
    const current = Number.isFinite(active.deadlineMs)
      ? Math.max(0, Math.ceil((active.deadlineMs - performance.now()) / 1000))
      : Number.POSITIVE_INFINITY;
    return { current, total: active.totalTimeout };
  }

  getTimer(): RpcTimer | null {
    if (this.state.kind !== "active" || !this.state.activeRpc) {
      return null;
    }
    return this.timerOf(this.state.activeRpc);
  }

  hasListenerCapacity(): boolean {
    return this.listeners.size < MAX_LISTENERS_PER_SESSION;
  }

  private encodeActiveRpc(active: ActiveRpc, timer = this.timerOf(active)): string {
    return JSON.stringify({
      type: "rpc",
      data: {
        id: active.id,
        timer,
        request: base64Encode(PbRpcRequest.encode(active.request).finish()),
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

  async *stream(
    roomSignal: AbortSignal,
    clientSignal: AbortSignal,
  ): AsyncGenerator<string> {
    if (clientSignal.aborted) {
      return;
    }

    // Capture the deterministic snapshot synchronously before yielding so live frames cannot slip through a gap.
    const snapshot: string[] = [this.initializedFrame];
    if (this.latestNotificationFrame) {
      snapshot.push(this.latestNotificationFrame);
    }
    if (this.latestErrorFrame) {
      snapshot.push(this.latestErrorFrame);
    }
    const activeRpc = this.state.kind === "active" ? this.state.activeRpc : null;
    snapshot.push(activeRpc ? this.encodeActiveRpc(activeRpc) : EMPTY_RPC_FRAME);
    const oppTimer =
      this.state.kind === "active" ? this.state.opp.getTimer() : null;
    snapshot.push(
      oppTimer
        ? JSON.stringify({ type: "oppRpc", oppTimer } satisfies SSEPayload)
        : EMPTY_OPP_RPC_FRAME,
    );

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

    const queue: string[] = [];
    let head = 0;
    let overflowed = false;
    let wakeup: (() => void) | null = null;
    const signalWakeup = () => {
      wakeup?.();
      wakeup = null;
    };
    const push = (frame: string) => {
      if (queue.length - head >= MAX_SSE_QUEUE_SIZE) {
        overflowed = true;
        signalWakeup();
        return;
      }
      queue.push(frame);
      signalWakeup();
    };

    const combinedSignal = AbortSignal.any([roomSignal, clientSignal]);
    // Register live listener synchronously with snapshot capture to guarantee zero missed frames.
    this.listeners.add(push);
    combinedSignal.addEventListener("abort", signalWakeup, { once: true });

    // On queue overflow, close the HTTP stream without CLOSED_FRAME so clients reconnect and resync.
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

        if (clientSignal.aborted || overflowed) {
          return;
        }
        if (roomSignal.aborted || this.isClosed) {
          yield CLOSED_FRAME;
          return;
        }
        const timedOut = await new Promise<boolean>((resolve) => {
          const pingTimer = setTimeout(() => {
            wakeup = null;
            resolve(true);
          }, KEEPALIVE_PING_INTERVAL_MS);
          wakeup = () => {
            clearTimeout(pingTimer);
            resolve(false);
          };
        });
        if (timedOut && !combinedSignal.aborted && head === queue.length) {
          yield PING_FRAME;
        }
      }
    } finally {
      this.listeners.delete(push);
      combinedSignal.removeEventListener("abort", signalWakeup);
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
    if (
      this.lastAcceptedRpc !== null &&
      this.lastAcceptedRpc.id === response.id &&
      this.lastAcceptedRpc.payload === response.response
    ) {
      return;
    }
    if (this.state.kind !== "active" || !this.state.activeRpc) {
      throw new DomainError("not_found", "No rpc now");
    }
    const { activeRpc } = this.state;
    if (activeRpc.id !== response.id) {
      console.error(activeRpc, response);
      throw new DomainError("not_found", "Rpc id not match");
    }
    let decoded: RpcResponse;
    try {
      decoded = PbRpcResponse.decode(base64Decode(response.response));
    } catch {
      throw new DomainError("bad_request", "Invalid RPC response");
    }
    if (
      !decoded.response ||
      decoded.response.$case !== activeRpc.request.request?.$case
    ) {
      throw new DomainError("bad_request", "Invalid RPC response");
    }
    this.lastAcceptedRpc = { id: response.id, payload: response.response };
    activeRpc.resolve(decoded);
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
    const id = this.nextRpcId++;
    const turn = activeState.clock.beginTurn(request.request?.$case);
    const deadlineMs = Number.isFinite(turn.timeoutSeconds)
      ? performance.now() + turn.timeoutSeconds * 1000
      : Number.POSITIVE_INFINITY;
    const rpcAbort = new AbortController();

    try {
      return await new Promise<RpcResponse>((resolve, reject) => {
        let settled = false;
        let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
        const settle = (action: () => void) => {
          if (settled) {
            return;
          }
          settled = true;
          clearTimeout(timeoutHandle);
          rpcAbort.abort();
          action();
        };

        const active: ActiveRpc = {
          id,
          request,
          deadlineMs,
          totalTimeout: turn.totalSeconds,
          resolve: (response) =>
            settle(() => {
              const remaining = Number.isFinite(deadlineMs)
                ? Math.ceil((deadlineMs - performance.now()) / 1000)
                : Number.POSITIVE_INFINITY;
              turn.finish(remaining);
              activeState.contiguousTimeouts = 0;
              resolve(response);
            }),
        };

        activeState.activeRpc = active;
        const timer = this.timerOf(active);
        this.emitFrame(this.encodeActiveRpc(active, timer));
        activeState.opp.sendOppRpc(timer);

        if (Number.isFinite(turn.timeoutSeconds)) {
          timeoutHandle = setTimeout(
            () =>
              settle(() => {
                turn.finish(0);
                Promise.try(() => this.handleTimeout(activeState, request)).then(
                  resolve,
                  reject,
                );
              }),
            Math.max(0, (turn.timeoutSeconds + RPC_GRACE_SECONDS) * 1000),
          );
        }

        activeState.roomSignal.addEventListener(
          "abort",
          () => settle(() => reject(new Error("Room terminated"))),
          { once: true, signal: rpcAbort.signal },
        );
      });
    } finally {
      rpcAbort.abort();
      activeState.activeRpc = null;
      this.emitFrame(EMPTY_RPC_FRAME);
      activeState.opp.sendOppRpc(null);
    }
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
      activeRpc: null,
      contiguousTimeouts: 0,
    };
    this.initializedFrame = this.emit(initialized);
  }

  private get isClosed() {
    return this.state.kind === "closed";
  }

  close() {
    this.state = { kind: "closed" };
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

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
import { DomainError } from "../http.ts";
import { RPC_GRACE_SECONDS } from "../protocol.ts";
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

export class TurnClock {
  private readonly config: RoomConfig;
  private roundTimeout: number;
  private initialRoundTimeout: number;
  private mutationExtraTimeout = 0;
  private roundEpoch = 0;

  constructor(config: RoomConfig) {
    this.config = config;
    this.initialRoundTimeout = this.roundTimeout = config.initTotalActionTime;
  }

  resetRound() {
    this.roundEpoch++;
    this.initialRoundTimeout = this.roundTimeout =
      this.config.roundTotalActionTime;
  }

  addMutationBonus(mutationCount: number) {
    if (mutationCount > 0) {
      this.mutationExtraTimeout += 0.5 * mutationCount;
    }
  }

  beginTurn(method: RpcMethod | undefined) {
    const roundTimeout = this.roundTimeout;
    const extraTimeout = Math.ceil(this.mutationExtraTimeout);
    const epoch = this.roundEpoch;
    let finished = false;

    if (method === "rerollDice") {
      const actionTimeout = this.config.rerollTime;
      const clearMutationExtra = () => {
        if (finished || epoch !== this.roundEpoch) {
          return;
        }
        finished = true;
        this.mutationExtraTimeout = 0;
      };
      return {
        timeoutSeconds: extraTimeout + actionTimeout,
        totalSeconds: this.initialRoundTimeout + actionTimeout,
        finish: clearMutationExtra,
        timeout: clearMutationExtra,
      };
    }

    const actionTimeout = this.config.actionTime;
    return {
      timeoutSeconds: extraTimeout + roundTimeout + actionTimeout,
      totalSeconds: this.initialRoundTimeout + actionTimeout,
      finish: (remainingSeconds: number) => {
        if (finished || epoch !== this.roundEpoch) {
          return;
        }
        finished = true;
        // Clamp to 0 so responses arriving inside RPC grace never make roundTimeout negative.
        this.roundTimeout = Math.max(
          0,
          Math.min(roundTimeout, remainingSeconds + 1),
        );
        this.mutationExtraTimeout = 0;
      },
      timeout: () => {
        if (finished || epoch !== this.roundEpoch) {
          return;
        }
        finished = true;
        this.roundTimeout = 0;
        this.mutationExtraTimeout = 0;
      },
    };
  }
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

type PendingRpc = {
  readonly kind: "pending";
  readonly id: number;
  readonly request: RpcRequest;
  readonly deadlineMs: number;
  readonly totalTimeout: number;
  readonly lastAccepted: AcceptedRpc | null;
  readonly settle: (outcome: RpcOutcome) => void;
};

type RpcSlot =
  | { readonly kind: "idle"; readonly lastAccepted: AcceptedRpc | null }
  | PendingRpc;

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

interface Listener {
  push(frame: SseFrame): void;
  wake(): void;
}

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
  private readonly clock: SessionClock;
  private readonly listeners = new Set<Listener>();

  private state: SessionState = { kind: "waiting" };
  private nextSeq = 0;
  private initializedFrame: SseFrame;
  private latestNotificationFrame: SseFrame | null = null;
  private latestErrorFrame: SseFrame | null = null;
  private nextRpcId = 0;

  constructor(info: PlayerInfo, clock: SessionClock = SYSTEM_CLOCK) {
    this.info = info;
    this.clock = clock;
    this.initializedFrame = this.makeFrame(WAITING_FRAME);
  }

  private get isClosed() {
    return this.state.kind === "closed";
  }

  private makeFrame(data: string): SseFrame {
    return { id: String(++this.nextSeq), data };
  }

  private emit(payload: SSEPayload): SseFrame {
    const frame = this.makeFrame(JSON.stringify(payload));
    for (const listener of this.listeners) {
      listener.push(frame);
    }
    return frame;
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
    return this.state.kind === "closed" ? this.state.lastAccepted : null;
  }

  private timerOf(pending: PendingRpc): RpcTimer {
    const current = Number.isFinite(pending.deadlineMs)
      ? Math.max(0, Math.ceil((pending.deadlineMs - this.clock.now()) / 1000))
      : Number.POSITIVE_INFINITY;
    return { current, total: pending.totalTimeout };
  }

  getTimer(): RpcTimer | null {
    if (this.state.kind !== "active" || this.state.rpc.kind !== "pending") {
      return null;
    }
    return this.timerOf(this.state.rpc);
  }

  private buildRpcPayload(
    pending: PendingRpc,
    timer = this.timerOf(pending),
  ): SSERpc {
    return {
      type: "rpc",
      data: {
        id: pending.id,
        timer,
        request: base64Encode(PbRpcRequest.encode(pending.request).finish()),
      },
    };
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
        pendingRpc
          ? JSON.stringify(this.buildRpcPayload(pendingRpc))
          : EMPTY_RPC_FRAME,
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

    const queue: SseFrame[] = [];
    let wakeup: (() => void) | null = null;
    const wake = () => {
      wakeup?.();
      wakeup = null;
    };
    const listener: Listener = {
      push(frame) {
        queue.push(frame);
        wake();
      },
      wake,
    };

    const combinedSignal = AbortSignal.any([roomSignal, clientSignal]);
    this.listeners.add(listener);
    combinedSignal.addEventListener("abort", wake, { once: true });

    try {
      for (const frame of snapshot) {
        if (clientSignal.aborted) {
          return;
        }
        yield frame;
      }

      while (!clientSignal.aborted) {
        for (const frame of queue.splice(0)) {
          if (clientSignal.aborted) {
            return;
          }
          yield frame;
        }

        if (clientSignal.aborted) {
          return;
        }
        if (roomSignal.aborted || this.isClosed) {
          yield this.makeFrame(CLOSED_FRAME);
          return;
        }

        const timedOut = await new Promise<boolean>((resolve) => {
          const pingTimer = this.clock.setTimeout(() => {
            wakeup = null;
            resolve(true);
          }, KEEPALIVE_PING_INTERVAL_MS);
          wakeup = () => {
            this.clock.clearTimeout(pingTimer);
            resolve(false);
          };
        });
        if (timedOut && !combinedSignal.aborted && queue.length === 0) {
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

  async rpc(request: RpcRequest): Promise<RpcResponse> {
    if (this.state.kind !== "active" || this.state.roomSignal.aborted) {
      throw new Error("Room terminated");
    }
    const active = this.state;
    if (active.rpc.kind !== "idle") {
      throw new DomainError("conflict", "Concurrent RPC is not supported");
    }
    const id = this.nextRpcId++;
    const prevLastAccepted = active.rpc.lastAccepted;
    const turn = active.clock.beginTurn(request.request?.$case);
    const deadlineMs = Number.isFinite(turn.timeoutSeconds)
      ? this.clock.now() + turn.timeoutSeconds * 1000
      : Number.POSITIVE_INFINITY;
    const rpcAbort = new AbortController();

    return await new Promise<RpcResponse>((resolve, reject) => {
      let timeoutHandle: unknown;

      const settle = (outcome: RpcOutcome) => {
        if (active.rpc.kind !== "pending" || active.rpc.id !== id) {
          return;
        }
        active.rpc = {
          kind: "idle",
          lastAccepted:
            outcome.kind === "answered" ? outcome.accepted : prevLastAccepted,
        };
        if (typeof timeoutHandle !== "undefined") {
          this.clock.clearTimeout(timeoutHandle);
          timeoutHandle = undefined;
        }
        rpcAbort.abort();
        this.emit({ type: "rpc", data: null });
        active.opp.sendOppRpc(null);

        if (outcome.kind === "answered") {
          const remaining = Number.isFinite(deadlineMs)
            ? Math.ceil((deadlineMs - this.clock.now()) / 1000)
            : Number.POSITIVE_INFINITY;
          turn.finish(remaining);
          active.contiguousTimeouts = 0;
          resolve(outcome.response);
          return;
        }
        if (outcome.kind === "timed_out") {
          turn.timeout();
          active.contiguousTimeouts++;
          if (this.info.isGuest && active.contiguousTimeouts >= 3) {
            active.game.giveUp(active.who);
            reject(new Error("Give up actions due to too many timeout of guest"));
            return;
          }
          Promise.try(() => defaultTimeoutResponse(request)).then(
            resolve,
            reject,
          );
          return;
        }
        reject(new Error("Room terminated"));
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
      active.rpc = pending;

      const timer = this.timerOf(pending);
      this.emit(this.buildRpcPayload(pending, timer));
      active.opp.sendOppRpc(timer);

      if (Number.isFinite(turn.timeoutSeconds)) {
        timeoutHandle = this.clock.setTimeout(
          () => settle({ kind: "timed_out" }),
          Math.max(0, (turn.timeoutSeconds + RPC_GRACE_SECONDS) * 1000),
        );
      }

      active.roomSignal.addEventListener(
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

  close() {
    const lastAccepted = this.getLastAccepted();
    if (this.state.kind === "active" && this.state.rpc.kind === "pending") {
      this.state.rpc.settle({ kind: "aborted" });
    }
    this.state = { kind: "closed", lastAccepted };
    for (const listener of this.listeners) {
      listener.wake();
    }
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
    rerollDice: async () => ({ diceToReroll: [] }),
    switchHands: async () => ({ removedHandIds: [] }),
    selectOption: async () => ({ selectedIndex: 0 }),
    selectCard: async ({ candidateDefinitionIds }) => {
      const selectedDefinitionId = candidateDefinitionIds[0];
      if (typeof selectedDefinitionId === "undefined") {
        throw new Error("No card candidates available for timeout");
      }
      return { selectedDefinitionId };
    },
  })(request);
}

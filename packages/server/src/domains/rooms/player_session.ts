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
import { DomainError } from "../../infra/errors.ts";
import { RPC_GRACE_SECONDS } from "../../protocol.ts";
import { TurnClock } from "./clock.ts";
import { SseChannel, type SseClock, type SseFrame } from "./sse_channel.ts";
import type {
  PlayerActionResponse,
  PlayerInfo,
  RoomConfig,
  RpcTimer,
  SSEInitialized,
  SSEPayload,
  SSERpc,
} from "./types.ts";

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

export interface SessionClock extends SseClock {
  now(): number;
}

export type { SseFrame };

const SYSTEM_CLOCK: SessionClock = {
  now: () => performance.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) =>
    clearTimeout(handle as ReturnType<typeof setTimeout>),
};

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
  private readonly channel: SseChannel;

  private state: SessionState = { kind: "waiting" };
  private initializedFrame: SseFrame;
  private latestNotificationFrame: SseFrame | null = null;
  private latestErrorFrame: SseFrame | null = null;
  private nextRpcId = 0;

  constructor(info: PlayerInfo, sessionClock: SessionClock = SYSTEM_CLOCK) {
    this.info = info;
    this.sessionClock = sessionClock;
    this.channel = new SseChannel({
      pingFrame: PING_FRAME,
      closedFrame: CLOSED_FRAME,
      clock: sessionClock,
    });
    this.initializedFrame = this.channel.makeFrame(WAITING_FRAME);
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
    return this.channel.hasCapacity();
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
    return this.channel.broadcast(JSON.stringify(payload));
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
      this.channel.makeFrame(
        pendingRpc ? this.encodePendingRpc(pendingRpc) : EMPTY_RPC_FRAME,
      ),
    );
    const oppTimer =
      this.state.kind === "active" ? this.state.opp.getTimer() : null;
    snapshot.push(
      this.channel.makeFrame(
        oppTimer
          ? JSON.stringify({ type: "oppRpc", oppTimer } satisfies SSEPayload)
          : EMPTY_OPP_RPC_FRAME,
      ),
    );
    return snapshot;
  }

  stream(
    roomSignal: AbortSignal,
    clientSignal: AbortSignal,
  ): AsyncGenerator<SseFrame> {
    return this.channel.stream(roomSignal, clientSignal, () =>
      this.buildSnapshot(),
    );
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
    this.channel.broadcastConflated(data);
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
        this.channel.broadcast(EMPTY_RPC_FRAME);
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
      this.channel.broadcast(this.encodePendingRpc(pending, timer));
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

  close() {
    const lastAccepted = this.getLastAccepted();
    if (this.state.kind === "active" && this.state.rpc.kind === "pending") {
      this.state.rpc.settle({ kind: "aborted" });
    }
    this.state = { kind: "closed", lastAccepted };
    this.channel.close();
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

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
  Notification as PbNotification,
  RpcRequest as PbRpcRequest,
  RpcResponse as PbRpcResponse,
} from "@gi-tcg/typings";
import { DomainError } from "../errors.ts";
import { TurnClock } from "./clock.ts";
import { defaultTimeoutResponse } from "./policy.ts";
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

const WAITING_FRAME = JSON.stringify({ type: "waiting" } satisfies SSEPayload);
const PING_FRAME = JSON.stringify({ type: "ping" } satisfies SSEPayload);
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

interface SessionBinding {
  readonly who: 0 | 1;
  readonly game: InternalGame;
  readonly opp: PlayerSession;
  readonly clock: TurnClock;
  readonly roomSignal: AbortSignal;
}

export class PlayerSession implements PlayerIO {
  readonly info: PlayerInfo;
  private readonly listeners = new Set<(frame: string) => void>();

  private binding: SessionBinding | null = null;
  private initializedFrame = WAITING_FRAME;
  private latestNotificationFrame: string | null = null;
  private latestErrorFrame: string | null = null;

  private nextRpcId = 0;
  private activeRpc: ActiveRpc | null = null;
  private contiguousTimeouts = 0;
  private closed = false;

  constructor(info: PlayerInfo) {
    this.info = info;
  }

  resetRoundClock() {
    this.binding?.clock.resetRound();
  }

  private timerOf(active: ActiveRpc): RpcTimer {
    const current = Number.isFinite(active.deadlineMs)
      ? Math.max(0, Math.ceil((active.deadlineMs - performance.now()) / 1000))
      : Number.POSITIVE_INFINITY;
    return { current, total: active.totalTimeout };
  }

  getTimer(): RpcTimer | null {
    return this.activeRpc ? this.timerOf(this.activeRpc) : null;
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

    // Always replay the deterministic snapshot first, even for finished rooms.
    yield this.initializedFrame;
    if (this.latestNotificationFrame) {
      yield this.latestNotificationFrame;
    }
    if (this.latestErrorFrame) {
      yield this.latestErrorFrame;
    }
    yield this.activeRpc
      ? this.encodeActiveRpc(this.activeRpc)
      : EMPTY_RPC_FRAME;
    const oppTimer = this.binding?.opp.getTimer() ?? null;
    yield oppTimer
      ? JSON.stringify({ type: "oppRpc", oppTimer } satisfies SSEPayload)
      : EMPTY_OPP_RPC_FRAME;

    if (roomSignal.aborted || this.closed) {
      return;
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
    this.listeners.add(push);
    combinedSignal.addEventListener("abort", signalWakeup, { once: true });

    try {
      while (!clientSignal.aborted && !overflowed) {
        while (head < queue.length) {
          if (clientSignal.aborted || overflowed) {
            return;
          }
          yield queue[head++]!;
        }
        queue.length = 0;
        head = 0;

        if (roomSignal.aborted || this.closed) {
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
    this.binding?.clock.addMutationBonus(notification.mutation.length);
  }

  sendOppRpc(oppTimer: RpcTimer | null) {
    if (oppTimer === null) {
      this.emitFrame(EMPTY_OPP_RPC_FRAME);
      return;
    }
    this.emit({ type: "oppRpc", oppTimer });
  }

  receiveResponse(response: PlayerActionResponse) {
    if (!this.activeRpc) {
      throw new DomainError("not_found", "No rpc now");
    }
    if (this.activeRpc.id !== response.id) {
      console.error(this.activeRpc, response);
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
      decoded.response.$case !== this.activeRpc.request.request?.$case
    ) {
      throw new DomainError("bad_request", "Invalid RPC response");
    }
    this.activeRpc.resolve(decoded);
  }

  private handleTimeout(
    binding: SessionBinding,
    request: RpcRequest,
  ): Promise<RpcResponse> {
    this.contiguousTimeouts++;
    if (this.info.isGuest && this.contiguousTimeouts >= 3) {
      binding.game.giveUp(binding.who);
      throw new Error("Give up actions due to too many timeout of guest");
    }
    return defaultTimeoutResponse(request);
  }

  async rpc(request: RpcRequest): Promise<RpcResponse> {
    const binding = this.binding;
    if (!binding || binding.roomSignal.aborted) {
      throw new Error("Room terminated");
    }

    const id = this.nextRpcId++;
    const turn = binding.clock.beginTurn(request.request?.$case);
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
              this.contiguousTimeouts = 0;
              resolve(response);
            }),
        };

        this.activeRpc = active;
        const timer = this.timerOf(active);
        this.emitFrame(this.encodeActiveRpc(active, timer));
        binding.opp.sendOppRpc(timer);

        if (Number.isFinite(turn.timeoutSeconds)) {
          timeoutHandle = setTimeout(
            () =>
              settle(() => {
                turn.finish(0);
                Promise.try(() => this.handleTimeout(binding, request)).then(
                  resolve,
                  reject,
                );
              }),
            Math.max(0, (turn.timeoutSeconds + RPC_GRACE_SECONDS) * 1000),
          );
        }

        binding.roomSignal.addEventListener(
          "abort",
          () => settle(() => reject(new Error("Room terminated"))),
          { once: true, signal: rpcAbort.signal },
        );
      });
    } finally {
      rpcAbort.abort();
      this.activeRpc = null;
      this.emitFrame(EMPTY_RPC_FRAME);
      binding.opp.sendOppRpc(null);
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
    const initialized: SSEInitialized = {
      type: "initialized",
      profile: config.profile,
      who,
      config,
      myPlayerInfo: this.info,
      oppPlayerInfo: opp.info,
    };
    this.binding = {
      who,
      game,
      opp,
      clock: new TurnClock(config),
      roomSignal,
    };
    this.initializedFrame = this.emit(initialized);
  }

  close() {
    this.closed = true;
    this.binding = null;
    this.listeners.clear();
  }
}

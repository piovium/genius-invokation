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
import { AppError } from "../http";
import { TurnClock } from "./clock";
import { defaultTimeoutResponse } from "./policy";
import type {
  PlayerActionResponse,
  PlayerInfo,
  RoomConfig,
  RpcTimer,
  SSEError,
  SSEInitialized,
  SSENotification,
  SSEOppRpc,
  SSEPayload,
  SSERpc,
} from "./types";

interface ActiveRpc {
  readonly id: number;
  readonly request: RpcRequest;
  timeout: number;
  readonly totalTimeout: number;
  resolve(response: RpcResponse): void;
}

export class PlayerSession implements PlayerIO {
  private readonly clock = new TurnClock();
  private readonly listeners = new Set<(payload: SSEPayload) => void>();

  private initialized: SSEInitialized | null = null;
  private latestNotification: SSENotification | null = null;
  private latestError: SSEError | null = null;

  private nextRpcId = 0;
  private activeRpc: ActiveRpc | null = null;
  private contiguousTimeouts = 0;

  private oppPlayer: PlayerSession | null = null;
  private game: InternalGame | null = null;
  private who: 0 | 1 = 0;
  private roomSignal: AbortSignal | null = null;

  constructor(public readonly info: PlayerInfo) {}

  configureClock(config: RoomConfig) {
    this.clock.configure(config);
  }

  resetRoundClock() {
    this.clock.resetRound();
  }

  getTimer(): RpcTimer | null {
    if (!this.activeRpc) {
      return null;
    }
    return {
      current: this.activeRpc.timeout,
      total: this.activeRpc.totalTimeout,
    };
  }

  currentAction(): SSERpc {
    if (!this.activeRpc) {
      return { type: "rpc", data: null };
    }
    return {
      type: "rpc",
      data: {
        id: this.activeRpc.id,
        timer: this.getTimer()!,
        request: base64Encode(
          PbRpcRequest.encode(this.activeRpc.request).finish(),
        ),
      },
    };
  }

  private currentOppRpc(): SSEOppRpc {
    return {
      type: "oppRpc",
      oppTimer: this.oppPlayer?.getTimer() ?? null,
    };
  }

  private emit(payload: SSEPayload) {
    for (const listener of this.listeners) {
      listener(payload);
    }
  }

  subscribe(
    listener: (payload: SSEPayload) => void,
    signal: AbortSignal,
  ): () => void {
    if (signal.aborted) {
      return () => {};
    }
    listener(this.initialized ?? { type: "waiting" });
    if (this.latestNotification) {
      listener(this.latestNotification);
    }
    if (this.latestError) {
      listener(this.latestError);
    }
    listener(this.currentAction());
    listener(this.currentOppRpc());

    this.listeners.add(listener);
    const unsubscribe = () => {
      this.listeners.delete(listener);
    };
    signal.addEventListener("abort", unsubscribe, { once: true });
    return () => {
      signal.removeEventListener("abort", unsubscribe);
      unsubscribe();
    };
  }

  notify(notification: Notification) {
    const payload: SSENotification = {
      type: "notification",
      data: base64Encode(PbNotification.encode(notification).finish()),
    };
    this.latestNotification = payload;
    this.emit(payload);
    this.clock.addMutationBonus(notification.mutation.length);
  }

  sendOppRpc(oppTimer: RpcTimer | null) {
    this.emit({ type: "oppRpc", oppTimer });
  }

  receiveResponse(response: PlayerActionResponse) {
    if (!this.activeRpc) {
      throw new AppError(404, "No rpc now");
    }
    if (this.activeRpc.id !== response.id) {
      console.error(this.activeRpc, response);
      throw new AppError(404, "Rpc id not match");
    }
    let decoded: RpcResponse;
    try {
      decoded = PbRpcResponse.decode(base64Decode(response.response));
    } catch {
      throw new AppError(400, "Invalid RPC response");
    }
    if (
      !decoded.response ||
      decoded.response.$case !== this.activeRpc.request.request?.$case
    ) {
      throw new AppError(400, "Invalid RPC response");
    }
    this.activeRpc.resolve(decoded);
  }

  private handleTimeout(request: RpcRequest): Promise<RpcResponse> {
    this.contiguousTimeouts++;
    if (this.info.isGuest && this.contiguousTimeouts >= 3) {
      this.game?.giveUp(this.who);
      throw new Error("Give up actions due to too many timeout of guest");
    }
    return defaultTimeoutResponse(request);
  }

  async rpc(request: RpcRequest): Promise<RpcResponse> {
    if (this.roomSignal?.aborted) {
      throw new Error("Room terminated");
    }
    const id = this.nextRpcId++;
    const turn = this.clock.beginTurn(request.request?.$case);

    try {
      return await new Promise<RpcResponse>((resolve, reject) => {
        let settled = false;
        const cleanup = () => {
          clearInterval(timer);
          this.roomSignal?.removeEventListener("abort", onRoomAbort);
        };
        const onRoomAbort = () => {
          if (settled) {
            return;
          }
          settled = true;
          cleanup();
          reject(new Error("Room terminated"));
        };

        const active: ActiveRpc = {
          id,
          request,
          timeout: turn.timeout,
          totalTimeout: turn.totalTimeout,
          resolve: (response) => {
            if (settled) {
              return;
            }
            settled = true;
            cleanup();
            turn.finish(active.timeout);
            this.contiguousTimeouts = 0;
            resolve(response);
          },
        };

        this.activeRpc = active;
        this.emit(this.currentAction());
        this.oppPlayer?.sendOppRpc(this.getTimer());

        const timer = setInterval(() => {
          active.timeout--;
          if (active.timeout <= -2) {
            if (settled) {
              return;
            }
            settled = true;
            cleanup();
            turn.finish(0);
            Promise.try(() => this.handleTimeout(request)).then(resolve, reject);
          }
        }, 1000);

        this.roomSignal?.addEventListener("abort", onRoomAbort, { once: true });
      });
    } finally {
      this.activeRpc = null;
      this.emit(this.currentAction());
      this.oppPlayer?.sendOppRpc(null);
    }
  }

  onError(error: unknown) {
    const payload: SSEError = {
      type: "error",
      message: inspect(error),
    };
    this.latestError = payload;
    this.emit(payload);
  }

  onInitialized(
    who: 0 | 1,
    game: InternalGame,
    oppPlayer: PlayerSession,
    config: RoomConfig,
    roomSignal: AbortSignal,
  ) {
    this.who = who;
    this.game = game;
    this.oppPlayer = oppPlayer;
    this.roomSignal = roomSignal;
    const payload: SSEInitialized = {
      type: "initialized",
      profile: config.profile,
      who,
      config,
      myPlayerInfo: this.info,
      oppPlayerInfo: oppPlayer.info,
    };
    this.initialized = payload;
    this.emit(payload);
  }

  close() {
    this.listeners.clear();
  }
}

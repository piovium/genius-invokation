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
import {
  Game as InternalGame,
  type Notification,
  type PlayerIO,
  type RpcRequest,
  type RpcResponse,
} from "@gi-tcg/core";
import {
  base64Decode,
  base64Encode,
  dispatchRpc,
  Notification as PbNotification,
  RpcRequest as PbRpcRequest,
  RpcResponse as PbRpcResponse,
} from "@gi-tcg/typings";
import { httpError } from "../http.ts";
import type { PlayerInfo, RoomConfig, RpcTimer, SSEPayload } from "./types.ts";

interface RpcResolver {
  id: number;
  request: RpcRequest;
  timeout: number;
  readonly totalTimeout: number;
  readonly timer: ReturnType<typeof setInterval>;
  resolve: (response: RpcResponse) => void;
}

type StreamListener = (event: SSEPayload | null) => void;

export class Player implements PlayerIO {
  readonly playerInfo: PlayerInfo;

  readonly #listeners = new Set<StreamListener>();
  #initialized: Extract<SSEPayload, { type: "initialized" }> | null = null;
  #lastNotification: Extract<SSEPayload, { type: "notification" }> | null =
    null;
  #lastError: Extract<SSEPayload, { type: "error" }> | null = null;
  #completed = false;

  #nextRpcId = 0;
  #rpcResolver: RpcResolver | null = null;
  #timeoutConfig: RoomConfig | null = null;
  #roundTimeout = Number.POSITIVE_INFINITY;
  #initialRoundTimeout = Number.POSITIVE_INFINITY;
  #mutationExtraTimeout = 0;
  #contiguousTimeoutRpcExecuted = 0;
  #oppPlayer: Player | null = null;
  #game: InternalGame | null = null;
  #who: 0 | 1 = 0;

  constructor(playerInfo: PlayerInfo) {
    this.playerInfo = playerInfo;
  }

  subscribe(
    onEvent: (event: SSEPayload) => void,
    onComplete: () => void,
  ): () => void {
    onEvent({ type: "waiting" });
    if (this.#initialized) {
      onEvent(this.#initialized);
      if (this.#lastNotification) {
        onEvent(this.#lastNotification);
      }
    }
    if (this.#lastError) {
      onEvent(this.#lastError);
    }
    onEvent(this.currentAction());
    onEvent({
      type: "oppRpc",
      oppTimer: this.#oppPlayer?.getTimer() ?? null,
    });

    if (this.#completed) {
      onComplete();
      return () => {};
    }

    const listener: StreamListener = (event) => {
      if (event === null) {
        onComplete();
      } else {
        onEvent(event);
      }
    };
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #emit(event: SSEPayload) {
    if (this.#completed) {
      return;
    }
    for (const listener of this.#listeners) {
      listener(event);
    }
  }

  setTimeoutConfig(config: RoomConfig) {
    this.#timeoutConfig = config;
    this.#initialRoundTimeout = this.#roundTimeout =
      config.initTotalActionTime ?? Number.POSITIVE_INFINITY;
  }

  resetRoundTimeout() {
    this.#initialRoundTimeout = this.#roundTimeout =
      this.#timeoutConfig?.roundTotalActionTime ?? Number.POSITIVE_INFINITY;
  }

  currentAction(): Extract<SSEPayload, { type: "rpc" }> {
    if (this.#rpcResolver) {
      return {
        type: "rpc",
        data: {
          id: this.#rpcResolver.id,
          timer: this.getTimer()!,
          request: base64Encode(
            PbRpcRequest.encode(this.#rpcResolver.request).finish(),
          ),
        },
      };
    }
    return { type: "rpc", data: null };
  }

  getTimer(): RpcTimer | null {
    if (this.#rpcResolver) {
      return {
        current: this.#rpcResolver.timeout,
        total: this.#rpcResolver.totalTimeout,
      };
    }
    return null;
  }

  receiveResponse(id: number, encodedResponse: string) {
    if (!this.#rpcResolver) {
      throw httpError(404, "No rpc now");
    }
    if (this.#rpcResolver.id !== id) {
      console.error(this.#rpcResolver, { id, response: encodedResponse });
      throw httpError(404, "Rpc id not match");
    }
    try {
      const rpcResponse = PbRpcResponse.decode(base64Decode(encodedResponse));
      if (
        !rpcResponse.response ||
        rpcResponse.response.$case !== this.#rpcResolver.request.request?.$case
      ) {
        throw new Error("RPC response method mismatch");
      }
      this.#rpcResolver.resolve(rpcResponse);
    } catch {
      throw httpError(400, "Invalid RPC response");
    }
  }

  notify(notification: Notification) {
    const event: Extract<SSEPayload, { type: "notification" }> = {
      type: "notification",
      data: base64Encode(PbNotification.encode(notification).finish()),
    };
    this.#lastNotification = event;
    if (this.#initialized) {
      this.#emit(event);
    }
    this.#mutationExtraTimeout += 0.5 * notification.mutation.length;
  }

  sendOppRpc(oppTimer: RpcTimer | null) {
    this.#emit({ type: "oppRpc", oppTimer });
  }

  #timeoutRpc(request: RpcRequest): Promise<RpcResponse> {
    this.#contiguousTimeoutRpcExecuted++;
    if (this.playerInfo.isGuest && this.#contiguousTimeoutRpcExecuted >= 3) {
      this.#game?.giveUp(this.#who);
      throw new Error("Give up actions due to too many timeout of guest");
    }
    return dispatchRpc({
      action: async ({ action }) => ({
        chosenActionIndex: action.findIndex(
          (c) => c.action?.$case === "declareEnd",
        ),
        usedDice: [],
      }),
      chooseActive: async ({ candidateIds }) => ({
        activeCharacterId: candidateIds[0]!,
      }),
      rerollDice: async () => ({ diceToReroll: [] }),
      switchHands: async () => ({ removedHandIds: [] }),
      selectOption: async () => ({ selectedIndex: 0 }),
      selectCard: async ({ candidateDefinitionIds }) => ({
        selectedDefinitionId: candidateDefinitionIds[0]!,
      }),
    })(request);
  }

  async rpc(request: RpcRequest): Promise<RpcResponse> {
    const id = this.#nextRpcId++;
    const roundTimeout = this.#roundTimeout;
    const isReroll = request.request?.$case === "rerollDice";
    const actionTimeout = isReroll
      ? (this.#timeoutConfig?.rerollTime ?? Number.POSITIVE_INFINITY)
      : (this.#timeoutConfig?.actionTime ?? Number.POSITIVE_INFINITY);
    const totalTimeout = this.#initialRoundTimeout + actionTimeout;
    const timeout =
      Math.ceil(this.#mutationExtraTimeout) +
      (isReroll ? actionTimeout : roundTimeout + actionTimeout);
    const setRoundTimeout = isReroll
      ? () => {
          this.#mutationExtraTimeout = 0;
        }
      : (remain: number) => {
          this.#roundTimeout = Math.min(roundTimeout, remain + 1);
          this.#mutationExtraTimeout = 0;
        };

    try {
      return await new Promise<RpcResponse>((resolve, reject) => {
        const timer = setInterval(() => {
          resolver.timeout--;
          if (resolver.timeout <= -2) {
            clearInterval(timer);
            setRoundTimeout(0);
            Promise.try(() => this.#timeoutRpc(request))
              .then(resolve)
              .catch(reject);
          }
        }, 1000);
        const resolver: RpcResolver = {
          id,
          request,
          timeout,
          totalTimeout,
          timer,
          resolve: (r) => {
            clearInterval(timer);
            setRoundTimeout(resolver.timeout);
            this.#contiguousTimeoutRpcExecuted = 0;
            resolve(r);
          },
        };
        this.#rpcResolver = resolver;
        this.#emit(this.currentAction());
        this.#oppPlayer?.sendOppRpc(this.getTimer()!);
      });
    } finally {
      this.#rpcResolver = null;
      this.#emit(this.currentAction());
      this.#oppPlayer?.sendOppRpc(null);
    }
  }

  onError(e: unknown) {
    const event: Extract<SSEPayload, { type: "error" }> = {
      type: "error",
      message: inspect(e),
    };
    this.#lastError = event;
    this.#emit(event);
  }

  onInitialized(who: 0 | 1, game: InternalGame, oppPlayer: Player) {
    this.#who = who;
    this.#game = game;
    this.#oppPlayer = oppPlayer;
    this.#initialized = {
      type: "initialized",
      profile: this.#timeoutConfig!.profile,
      who,
      config: this.#timeoutConfig,
      myPlayerInfo: this.playerInfo,
      oppPlayerInfo: oppPlayer.playerInfo,
    };
    this.#emit(this.#initialized);
    if (this.#lastNotification) {
      this.#emit(this.#lastNotification);
    }
  }

  complete() {
    if (this.#completed) {
      return;
    }
    this.#completed = true;
    // 对局结束（如认输/关闭）时停止挂起中的 RPC 倒计时并释放重引用，避免定时器与对象图泄漏
    if (this.#rpcResolver) {
      clearInterval(this.#rpcResolver.timer);
      this.#rpcResolver = null;
    }
    this.#game = null;
    this.#oppPlayer = null;
    this.#initialized = null;
    this.#lastNotification = null;
    this.#lastError = null;
    for (const listener of this.#listeners) {
      listener(null);
    }
    this.#listeners.clear();
  }
}

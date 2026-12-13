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

import { inspect } from "node:util";
import {
  CORE_VERSION,
  Game as InternalGame,
  serializeGameStateLog,
  type GameState,
  type GameStateLogEntry,
} from "@gi-tcg/core";
import { flip } from "@gi-tcg/utils";
import { httpError } from "../errors.ts";
import type { CompiledProfile } from "../profiles/types.ts";
import type { Player } from "./player.ts";
import {
  RoomStatus,
  type CreateRoomConfig,
  type PlayerId,
  type RoomConfig,
  type RoomInfo,
} from "./types.ts";

export type RoomStopHandler = (room: Room, game: InternalGame | null) => void;

export class Room {
  static readonly CORE_VERSION = CORE_VERSION;

  readonly id: number;
  readonly config: RoomConfig;
  readonly compiledProfile: CompiledProfile;

  readonly #hostWho: 0 | 1;
  readonly #onGameError?: (payload: unknown) => void;
  readonly #stateLog: GameStateLogEntry[] = [];
  readonly #onStopHandlers: RoomStopHandler[] = [];

  #game: InternalGame | null = null;
  #host: Player | null = null;
  #participant: Player | null = null;
  #terminated = false;
  #startedAt: Date | null = null;
  #endedAt: Date | null = null;

  constructor(
    id: number,
    createRoomConfig: CreateRoomConfig,
    compiledProfile: CompiledProfile,
    onGameError?: (payload: unknown) => void,
  ) {
    const { hostWho, ...config } = createRoomConfig;
    this.id = id;
    this.#hostWho = hostWho;
    this.config = config;
    this.compiledProfile = compiledProfile;
    this.#onGameError = onGameError;
  }

  getHost() {
    return this.#host;
  }

  get #players(): [Player | null, Player | null] {
    return this.#hostWho === 0
      ? [this.#host, this.#participant]
      : [this.#participant, this.#host];
  }

  getPlayer(who: 0 | 1): Player | null {
    return this.#players[who];
  }

  getPlayers(): Player[] {
    return this.#players.filter((player): player is Player => player !== null);
  }

  get status(): RoomStatus {
    if (!this.#game) {
      return RoomStatus.Waiting;
    }
    if (this.#terminated) {
      return RoomStatus.Finished;
    }
    return RoomStatus.Playing;
  }

  setHost(player: Player) {
    if (this.#host !== null) {
      throw httpError(409, "host already set");
    }
    this.#host = player;
    return this.#hostWho;
  }

  setParticipant(player: Player) {
    if (this.#host?.playerInfo.id === player.playerInfo.id) {
      throw httpError(409, "player already occupies the host seat");
    }
    if (this.#participant !== null) {
      throw httpError(409, "participant already set");
    }
    this.#participant = player;
    return flip(this.#hostWho);
  }

  start() {
    if (this.#terminated) {
      throw httpError(409, "room terminated");
    }
    const [player0, player1] = this.#players;
    if (player0 === null || player1 === null) {
      throw httpError(409, "player not ready");
    }
    let state: GameState;
    try {
      player0.setTimeoutConfig(this.config);
      player1.setTimeoutConfig(this.config);
      state = InternalGame.createInitialState({
        ...this.compiledProfile.profile.gameConfig,
        randomSeed: this.config.randomSeed,
        decks: [player0.playerInfo.deck, player1.playerInfo.deck],
        data: this.compiledProfile.data,
        versionBehavior: this.compiledProfile.profile.versionBehavior,
        hostWho: this.#hostWho,
      });
    } catch (e) {
      this.stop();
      throw httpError(
        500,
        `Failed to create initial game state: ${e}; propably due to invalid decks`,
      );
    }
    this.#startedAt = new Date();
    const game = new InternalGame(state);
    this.#game = game;
    game.onPause = async (pausedState, mutations, canResume) => {
      this.#stateLog.push({ state: pausedState, canResume });
      for (const mut of mutations) {
        if (mut.type === "changePhase" && mut.newPhase === "roll") {
          player0.resetRoundTimeout();
          player1.resetRoundTimeout();
        }
      }
    };
    game.onIoError = (e) => {
      if (e.who === 0) {
        player0.onError(e);
      } else if (e.who === 1) {
        player1.onError(e);
      }
    };
    game.players[0].io = player0;
    game.players[1].io = player1;
    player0.onInitialized(0, game, player1);
    player1.onInitialized(1, game, player0);
    void this.#runGame(game, player0, player1);
  }

  async #runGame(game: InternalGame, player0: Player, player1: Player) {
    try {
      await game.start();
    } catch (e) {
      player0.onError(e);
      player1.onError(e);
      this.#onGameError?.({
        em: inspect(e),
        gv: this.compiledProfile.profile.id,
        profile: this.compiledProfile.profile,
        ...serializeGameStateLog(this.#stateLog),
      });
    } finally {
      this.stop();
    }
  }

  giveUp(userId: PlayerId) {
    if (this.#players[0]?.playerInfo.id === userId) {
      this.#game?.giveUp(0);
    } else if (this.#players[1]?.playerInfo.id === userId) {
      this.#game?.giveUp(1);
    } else {
      throw httpError(404, `Player ${userId} not found`);
    }
  }

  stop() {
    if (this.#terminated) {
      return;
    }
    this.#terminated = true;
    this.#endedAt = new Date();
    this.#players[0]?.complete();
    this.#players[1]?.complete();
    for (const cb of this.#onStopHandlers) {
      cb(this, this.#game);
    }
  }

  onStop(cb: RoomStopHandler) {
    this.#onStopHandlers.push(cb);
  }

  getStateLog() {
    const players = ([0, 1] as const).map((who) => {
      const player = this.getPlayer(who)?.playerInfo;
      return player && { who, id: player.id, name: player.name };
    });
    return {
      ...serializeGameStateLog(this.#stateLog),
      gv: this.compiledProfile.profile.id,
      profile: this.compiledProfile.profile,
      m: {
        roomId: this.id,
        startedAt: this.#startedAt?.toISOString() ?? null,
        endedAt: this.#endedAt?.toISOString() ?? null,
        players,
      },
    };
  }

  getRoomInfo(): RoomInfo {
    return {
      id: this.id,
      profile: this.config.profile,
      config: this.config,
      status: this.status,
      watchable: this.config.watchable,
      players: this.getPlayers().map((player) => player.playerInfo),
    };
  }
}

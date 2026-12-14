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

import { inspect, promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import {
  CORE_VERSION,
  Game as InternalGame,
  serializeGameStateLog,
  type GameState,
  type GameStateLogEntry,
} from "@gi-tcg/core";
import { flip } from "@gi-tcg/utils";
import { httpError } from "../http.ts";
import type { CompiledProfile } from "../profiles/types.ts";
import type { Player } from "./player.ts";
import {
  RoomStatus,
  type CreateRoomConfig,
  type PlayerId,
  type RoomConfig,
  type RoomInfo,
} from "./types.ts";

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

export interface FinishedGameResult {
  readonly winner: 0 | 1 | null;
  readonly phase: string;
  readonly serializedLog: string;
}

type RoomStopHandler = (room: Room, result: FinishedGameResult | null) => void;

export class Room {
  static readonly CORE_VERSION = CORE_VERSION;

  readonly id: number;
  readonly config: RoomConfig;
  readonly compiledProfile: CompiledProfile;

  readonly #hostWho: 0 | 1;
  readonly #onGameError?: (payload: unknown) => void;
  readonly #stateLog: GameStateLogEntry[] = [];
  readonly #onStopHandlers: RoomStopHandler[] = [];

  #status: RoomStatus = RoomStatus.Waiting;
  #game: InternalGame | null = null;
  #archivedLogGzip: Promise<NonSharedBuffer> | null = null;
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

  getPlayers(): Player[] {
    return this.#players.filter((player) => player !== null);
  }

  get status(): RoomStatus {
    return this.#status;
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
        `Failed to create initial game state: ${e}; probably due to invalid decks`,
      );
    }
    this.#startedAt = new Date();
    const game = new InternalGame(state);
    this.#game = game;
    this.#status = RoomStatus.Playing;
    game.onPause = async (pausedState, mutations, canResume) => {
      this.#stateLog.push({ state: pausedState, canResume });
      if (
        mutations.some(
          (mut) => mut.type === "changePhase" && mut.newPhase === "roll",
        )
      ) {
        player0.resetRoundTimeout();
        player1.resetRoundTimeout();
      }
    };
    game.onIoError = (e) => {
      this.#players[e.who]?.onError(e);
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
    const who = this.#players.findIndex((p) => p?.playerInfo.id === userId);
    if (who !== 0 && who !== 1) {
      throw httpError(404, `Player ${userId} not found`);
    }
    this.#game?.giveUp(who);
  }

  stop() {
    if (this.#terminated) {
      return;
    }
    this.#terminated = true;
    this.#endedAt = new Date();
    this.#players[0]?.complete();
    this.#players[1]?.complete();

    // 对局结束时序列化并通过线程池异步压缩日志，随即释放 InternalGame 与完整状态快照以回收内存
    const game = this.#game;
    let result: FinishedGameResult | null = null;
    if (game) {
      this.#status = RoomStatus.Finished;
      const serializedLog = JSON.stringify(this.#buildStateLog());
      this.#archivedLogGzip = gzipAsync(serializedLog);
      this.#stateLog.length = 0;
      this.#game = null;
      result = {
        winner: game.state.winner,
        phase: game.state.phase,
        serializedLog,
      };
    }

    for (const cb of this.#onStopHandlers) {
      cb(this, result);
    }
  }

  onStop(cb: RoomStopHandler) {
    this.#onStopHandlers.push(cb);
  }

  async getGameLog(
    acceptsGzip: boolean,
  ): Promise<{ body: NonSharedBuffer | string; gzipped: boolean }> {
    if (this.#archivedLogGzip) {
      const compressed = await this.#archivedLogGzip;
      return acceptsGzip
        ? { body: compressed, gzipped: true }
        : {
            body: (await gunzipAsync(compressed)).toString("utf8"),
            gzipped: false,
          };
    }
    return { body: JSON.stringify(this.#buildStateLog()), gzipped: false };
  }

  #buildStateLog() {
    const players = ([0, 1] as const).map((who) => {
      const player = this.#players[who]?.playerInfo;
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

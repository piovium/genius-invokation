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

import { setTimeout as sleep } from "node:timers/promises";
import {
  Game as InternalGame,
  type GameState,
  type GameStateLogEntry,
  serializeGameStateLog,
} from "@gi-tcg/core";
import { DomainError } from "../../infra/errors.ts";
import type { PlayerId, RoomId } from "../../infra/ids.ts";
import type { TaskScope } from "../../infra/tasks.ts";
import type { CompiledProfile } from "../profiles/types.ts";
import type { PlayerSession } from "./player_session.ts";
import type {
  CreateRoomConfig,
  RoomConfig,
  RoomInfo,
  RoomStatus,
} from "./types.ts";

export type RoomStopEvent =
  | { readonly kind: "cancelled"; readonly room: Room }
  | {
      readonly kind: "completed";
      readonly room: Room;
      readonly game: InternalGame;
      readonly players: readonly [PlayerSession, PlayerSession];
      readonly endedAt: Date;
    };

export type RoomStopHandler = (event: RoomStopEvent) => void;

type RoomState =
  | {
      readonly status: "waiting";
      readonly host: PlayerSession;
      readonly idleAbort: AbortController;
    }
  | {
      readonly status: "playing";
      readonly host: PlayerSession;
      readonly players: readonly [PlayerSession, PlayerSession];
      readonly game: InternalGame;
      readonly startedAt: Date;
    }
  | {
      readonly status: "cancelled";
      readonly players: readonly [PlayerSession | null, PlayerSession | null];
      readonly endedAt: Date;
    }
  | {
      readonly status: "completed";
      readonly players: readonly [PlayerSession, PlayerSession];
      readonly startedAt: Date;
      readonly endedAt: Date;
    };

export class Room implements Disposable {
  readonly id: RoomId;
  readonly compiledProfile: CompiledProfile;
  readonly config: RoomConfig;
  private readonly hostWho: 0 | 1;
  private readonly tasks: TaskScope | undefined;
  private readonly abortController = new AbortController();
  private readonly stateLog: GameStateLogEntry[] = [];
  private readonly stopHandlers: RoomStopHandler[] = [];
  private state: RoomState;
  private serializedFinishedLog: string | null = null;

  constructor(
    id: RoomId,
    createRoomConfig: CreateRoomConfig,
    compiledProfile: CompiledProfile,
    host: PlayerSession,
    waitingTimeoutMs?: number,
    tasks?: TaskScope,
  ) {
    const { hostWho, ...config } = createRoomConfig;
    const idleAbort = new AbortController();
    this.id = id;
    this.compiledProfile = compiledProfile;
    this.hostWho = hostWho;
    this.tasks = tasks;
    this.config = config;
    this.state = { status: "waiting", host, idleAbort };

    if (
      typeof waitingTimeoutMs === "number" &&
      Number.isFinite(waitingTimeoutMs) &&
      waitingTimeoutMs > 0
    ) {
      void sleep(waitingTimeoutMs, undefined, {
        signal: AbortSignal.any([this.abortController.signal, idleAbort.signal]),
      })
        .then(() => {
          if (this.state.status === "waiting") {
            this.stop();
          }
        })
        .catch(() => {});
    }
  }

  get signal(): AbortSignal {
    return this.abortController.signal;
  }

  get status(): RoomStatus {
    if (
      this.state.status === "cancelled" ||
      this.state.status === "completed"
    ) {
      return "finished";
    }
    return this.state.status;
  }

  getHost(): PlayerSession | null {
    if (
      this.state.status === "cancelled" ||
      this.state.status === "completed"
    ) {
      return this.state.players[this.hostWho];
    }
    return this.state.host;
  }

  getPlayer(who: 0 | 1): PlayerSession | null {
    if (this.state.status === "waiting") {
      return who === this.hostWho ? this.state.host : null;
    }
    return this.state.players[who];
  }

  getPlayers(): PlayerSession[] {
    if (this.state.status === "waiting") {
      return [this.state.host];
    }
    return this.state.players.flatMap((player) => (player ? [player] : []));
  }

  getPlayerById(playerId: PlayerId): PlayerSession | null {
    return (
      this.getPlayers().find((player) => player.info.id === playerId) ?? null
    );
  }

  assertCanWatch(
    visitorId: PlayerId | null,
    targetPlayerId: PlayerId,
  ): PlayerSession {
    const players = this.getPlayers();
    const target = players.find((player) => player.info.id === targetPlayerId);
    if (!target) {
      throw new DomainError(
        "not_found",
        `Player ${targetPlayerId} not in room`,
      );
    }
    if (!this.config.watchable && visitorId !== targetPlayerId) {
      throw new DomainError(
        "unauthorized",
        `Room ${this.id} cannot be watched by other`,
      );
    }
    if (
      visitorId !== null &&
      visitorId !== targetPlayerId &&
      players.some((player) => player.info.id === visitorId)
    ) {
      throw new DomainError(
        "unauthorized",
        `You cannot watch ${targetPlayerId}, he is your opponent!`,
      );
    }
    return target;
  }

  assertCanReadGameLog(playerId: PlayerId): void {
    if (this.status !== "finished") {
      throw new DomainError("conflict", `Room ${this.id} is not finished`);
    }
    const isParticipant = this.getPlayers().some(
      (player) => player.info.id === playerId,
    );
    if (!this.config.watchable && !isParticipant) {
      throw new DomainError(
        "unauthorized",
        `Room ${this.id} is not watchable, and you are not in the room`,
      );
    }
  }

  onStop(handler: RoomStopHandler) {
    this.stopHandlers.push(handler);
  }

  joinAndStart(
    participant: PlayerSession,
    onGameError: (error: unknown) => void,
  ) {
    if (this.state.status !== "waiting") {
      throw new DomainError("conflict", `Room ${this.id} is not waiting`);
    }
    const { host, idleAbort } = this.state;
    if (host.info.id === participant.info.id) {
      throw new DomainError(
        "conflict",
        "player already occupies the host seat",
      );
    }

    const players: readonly [PlayerSession, PlayerSession] =
      this.hostWho === 0 ? [host, participant] : [participant, host];
    const [player0, player1] = players;

    let initialState: GameState;
    try {
      initialState = InternalGame.createInitialState({
        ...this.compiledProfile.profile.gameConfig,
        randomSeed: this.config.randomSeed,
        decks: [player0.info.deck, player1.info.deck],
        data: this.compiledProfile.data,
        versionBehavior: this.compiledProfile.profile.versionBehavior,
        hostRelatedExecution: true,
        hostWho: this.hostWho,
      });
    } catch (error) {
      this.stop();
      throw new DomainError(
        "internal",
        `Failed to create initial game state: ${error}; probably due to invalid decks`,
      );
    }

    idleAbort.abort();
    const game = new InternalGame(initialState);
    const startedAt = new Date();
    this.state = {
      status: "playing",
      host,
      players,
      game,
      startedAt,
    };

    game.onPause = async (state, mutations, canResume) => {
      this.stateLog.push({ state, canResume });
      for (const mut of mutations) {
        if (mut.type === "changePhase" && mut.newPhase === "roll") {
          player0.resetRoundClock();
          player1.resetRoundClock();
        }
      }
    };
    game.onIoError = (error) => {
      players[error.who].onError(error);
    };
    game.players[0].io = player0;
    game.players[1].io = player1;
    player0.bind(0, game, player1, this.config, this.signal);
    player1.bind(1, game, player0, this.config, this.signal);

    if (this.tasks) {
      this.tasks.spawn(`room-loop:${this.id}`, () =>
        this.runGameLoop(game, player0, player1, onGameError),
      );
    } else {
      void this.runGameLoop(game, player0, player1, onGameError);
    }
  }

  private async runGameLoop(
    game: InternalGame,
    player0: PlayerSession,
    player1: PlayerSession,
    onGameError: (error: unknown) => void,
  ) {
    try {
      await game.start();
    } catch (error) {
      if (!this.signal.aborted) {
        player0.onError(error);
        player1.onError(error);
        onGameError(error);
      }
    } finally {
      this.stop();
    }
  }

  giveUp(playerId: PlayerId) {
    if (this.state.status === "completed") {
      if (this.state.players.some((player) => player.info.id === playerId)) {
        return;
      }
      throw new DomainError("not_found", `Player ${playerId} not found`);
    }
    if (this.state.status !== "playing") {
      throw new DomainError("not_found", `Player ${playerId} not found`);
    }
    const [player0, player1] = this.state.players;
    if (player0.info.id === playerId) {
      this.state.game.giveUp(0);
    } else if (player1.info.id === playerId) {
      this.state.game.giveUp(1);
    } else {
      throw new DomainError("not_found", `Player ${playerId} not found`);
    }
  }

  stop() {
    if (
      this.state.status === "cancelled" ||
      this.state.status === "completed"
    ) {
      return;
    }
    const prev = this.state;
    const endedAt = new Date();
    let toClose: readonly PlayerSession[];
    let event: RoomStopEvent;

    if (prev.status === "waiting") {
      prev.idleAbort.abort();
      this.state = {
        status: "cancelled",
        players: this.hostWho === 0 ? [prev.host, null] : [null, prev.host],
        endedAt,
      };
      toClose = [prev.host];
      event = { kind: "cancelled", room: this };
    } else {
      this.state = {
        status: "completed",
        players: prev.players,
        startedAt: prev.startedAt,
        endedAt,
      };
      toClose = prev.players;
      event = {
        kind: "completed",
        room: this,
        game: prev.game,
        players: prev.players,
        endedAt,
      };
    }

    this.abortController.abort();
    for (const player of toClose) {
      player.close();
    }
    for (const handler of this.stopHandlers) {
      handler(event);
    }
    this.stopHandlers.length = 0;
  }

  [Symbol.dispose]() {
    this.stop();
  }

  private buildStateLog() {
    const players = ([0, 1] as const).map((who) => {
      const info = this.getPlayer(who)?.info;
      return info && { who, id: info.id, name: info.name };
    });
    const startedAt =
      this.state.status === "playing" || this.state.status === "completed"
        ? this.state.startedAt
        : null;
    const endedAt =
      this.state.status === "cancelled" || this.state.status === "completed"
        ? this.state.endedAt
        : null;

    return {
      ...serializeGameStateLog(this.stateLog),
      gv: this.compiledProfile.profile.id,
      profile: this.compiledProfile.profile,
      m: {
        roomId: this.id,
        startedAt: startedAt?.toISOString() ?? null,
        endedAt: endedAt?.toISOString() ?? null,
        players,
      },
    };
  }

  getSerializedStateLog(): string {
    if (this.status === "finished") {
      if (this.serializedFinishedLog === null) {
        this.serializedFinishedLog = JSON.stringify(this.buildStateLog());
        // Release intermediate GameState snapshots once finished; post-game retention reads the cached JSON.
        this.stateLog.length = 0;
      }
      return this.serializedFinishedLog;
    }
    return JSON.stringify(this.buildStateLog());
  }

  getStateLog() {
    if (this.serializedFinishedLog !== null) {
      return JSON.parse(this.serializedFinishedLog) as ReturnType<
        typeof this.buildStateLog
      >;
    }
    return this.buildStateLog();
  }

  getRoomInfo(): RoomInfo {
    return {
      id: this.id,
      profile: this.config.profile,
      config: this.config,
      status: this.status,
      watchable: this.config.watchable,
      players: this.getPlayers().map((player) => player.info),
    };
  }
}

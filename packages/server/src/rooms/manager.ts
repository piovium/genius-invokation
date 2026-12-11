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
import { setTimeout as sleep } from "node:timers/promises";
import { inspect } from "node:util";
import {
  Game as InternalGame,
  type GameState,
  type GameStateLogEntry,
  serializeGameStateLog,
} from "@gi-tcg/core";
import type { Deck } from "@gi-tcg/typings";
import { signGuestToken } from "../auth.ts";
import type { DeckWithDeckModel } from "../decks/index.ts";
import { verifyDeckForProfile } from "../decks/verify.ts";
import { createGuestId, DomainError, type TaskScope } from "../http.ts";
import type { ProfileRegistry } from "../profiles/index.ts";
import type { CompiledProfile } from "../profiles/schema.ts";
import type { DeployCoordinator } from "../redis.ts";
import type { UsersService } from "../users.ts";
import type { RoomArchiver } from "./archive.ts";
import { PlayerSession, type SseFrame } from "./session.ts";
import type {
  CreateRoomConfig,
  CreateRoomParams,
  GuestCreateRoomParams,
  GuestCreateRoomResult,
  GuestJoinRoomParams,
  GuestJoinRoomResult,
  PlayerActionResponse,
  PlayerId,
  PlayerInfo,
  RoomConfig,
  RoomInfo,
  RoomStatus,
  UserCreateRoomParams,
  UserCreateRoomResult,
} from "./types.ts";

const BLOCKED_ROOM_IDS = new Set([8964]);
const IDLE_ROOM_TIMEOUT_MS = 5 * 60 * 1000;
const FINISHED_ROOM_KEEP_MS = 5 * 60 * 1000;
const DEPLOYING_ROOM_KEEP_MS = 60 * 1000;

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
  readonly id: number;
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
    id: number,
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
    return this.state.status === "cancelled" || this.state.status === "completed"
      ? "finished"
      : this.state.status;
  }

  getHost(): PlayerSession | null {
    if (this.state.status === "cancelled" || this.state.status === "completed") {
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
    this.state = {
      status: "playing",
      host,
      players,
      game,
      startedAt: new Date(),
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

    const runLoop = async () => {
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
    };
    if (this.tasks) {
      this.tasks.spawn(`room-loop:${this.id}`, runLoop);
    } else {
      void runLoop();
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
    if (this.state.status === "cancelled" || this.state.status === "completed") {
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
    return this.serializedFinishedLog !== null
      ? (JSON.parse(this.serializedFinishedLog) as ReturnType<
          typeof this.buildStateLog
        >)
      : this.buildStateLog();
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

export interface RoomManagerDeps {
  readonly profiles: Pick<ProfileRegistry, "get">;
  readonly users: Pick<UsersService, "findById">;
  readonly getDeck: (
    userId: number,
    deckId: number,
  ) => Promise<DeckWithDeckModel | null>;
  readonly coordinator: DeployCoordinator;
  readonly archiver: RoomArchiver;
  readonly tasks: TaskScope;
  readonly jwtSecret: string;
  readonly drainOnShutdown?: boolean;
}

function toShuffled<T>(array: readonly T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i]!, result[j]!] = [result[j]!, result[i]!];
  }
  return result;
}

type ManagerLifecycle =
  | { readonly kind: "running"; readonly stopController: AbortController }
  | {
      readonly kind: "draining";
      readonly stopSignal: AbortSignal;
      readonly done: Promise<void>;
      readonly resolve: () => void;
    };

export class RoomManager implements AsyncDisposable {
  private readonly deps: RoomManagerDeps;
  private readonly roomIdPool = toShuffled(
    Array.from({ length: 10000 }, (_, i) => i).filter(
      (id) => !BLOCKED_ROOM_IDS.has(id),
    ),
  );
  private readonly rooms = new Map<number, Room>();
  private readonly activePlayerRooms = new Map<PlayerId, Room>();
  private readonly roomTrackTasks = new Map<Room, Promise<void>>();
  private lifecycle: ManagerLifecycle = {
    kind: "running",
    stopController: new AbortController(),
  };

  constructor(deps: RoomManagerDeps) {
    this.deps = deps;
  }

  private get isDraining(): boolean {
    return this.lifecycle.kind === "draining";
  }

  private get shutdownSignal(): AbortSignal {
    return this.lifecycle.kind === "running"
      ? this.lifecycle.stopController.signal
      : this.lifecycle.stopSignal;
  }

  waitForShutdown(): Promise<void> {
    if (this.lifecycle.kind === "draining") {
      return this.lifecycle.done;
    }
    console.log(`Waiting for ${this.rooms.size} rooms to stop...`);
    const { stopController } = this.lifecycle;
    const { promise: done, resolve } = Promise.withResolvers<void>();
    this.lifecycle = {
      kind: "draining",
      stopSignal: stopController.signal,
      done,
      resolve,
    };
    stopController.abort();
    const drainOnShutdown = this.deps.drainOnShutdown ?? true;
    for (const room of [...this.rooms.values()]) {
      if (!drainOnShutdown || room.status === "waiting") {
        room.stop();
      }
    }
    if (this.rooms.size === 0) {
      resolve();
    }
    return done;
  }

  [Symbol.asyncDispose]() {
    return this.waitForShutdown();
  }

  private requireRoom(roomId: number): Room {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new DomainError("not_found", `Room ${roomId} not found`);
    }
    return room;
  }

  currentRoom(playerId: PlayerId): RoomInfo | null {
    return this.activePlayerRooms.get(playerId)?.getRoomInfo() ?? null;
  }

  getRoom(roomId: number): RoomInfo {
    return this.requireRoom(roomId).getRoomInfo();
  }

  getAllRooms(guest: boolean): RoomInfo[] {
    return this.rooms
      .values()
      .filter(
        (room) =>
          room.status !== "finished" &&
          !room.config.private &&
          (!guest || room.config.allowGuest),
      )
      .map((room) => room.getRoomInfo())
      .toArray();
  }

  getRoomGameLogJson(playerId: PlayerId, roomId: number): string {
    const room = this.requireRoom(roomId);
    room.assertCanReadGameLog(playerId);
    return room.getSerializedStateLog();
  }

  private async resolveUserPlayer(
    userId: number,
    deckId: number,
    compiledProfile: CompiledProfile,
  ): Promise<PlayerInfo> {
    const [user, deck] = await Promise.all([
      this.deps.users.findById(userId),
      this.deps.getDeck(userId, deckId),
    ]);
    if (!user) {
      throw new DomainError("not_found", `User ${userId} not found`);
    }
    if (!deck) {
      throw new DomainError("not_found", `Deck ${deckId} not found`);
    }
    return {
      isGuest: false,
      id: userId,
      name: user.name ?? user.login,
      deck: await verifyDeckForProfile(deck, compiledProfile),
    };
  }

  private async resolveGuestPlayer(
    params: { name: string; deck: Deck; avatarUrl?: string | null },
    compiledProfile: CompiledProfile,
  ) {
    const playerId = createGuestId();
    const [deck, accessToken] = await Promise.all([
      verifyDeckForProfile(params.deck, compiledProfile),
      signGuestToken(playerId, this.deps.jwtSecret),
    ]);
    return {
      accessToken,
      playerId,
      playerInfo: {
        isGuest: true as const,
        id: playerId,
        name: params.name,
        deck,
        avatarUrl: params.avatarUrl,
      },
    };
  }

  private assertAcceptingRooms(action: "Creating" | "Joining") {
    if (this.isDraining) {
      throw new DomainError(
        "conflict",
        `${action} room is disabled now; we are planning a maintenance`,
      );
    }
  }

  private async assertNotDeploying() {
    if (this.isDraining || (await this.deps.coordinator.isDeploying())) {
      throw new DomainError(
        "conflict",
        "Creating room is disabled now; we are planning a maintenance",
      );
    }
  }

  async createRoomFromUser(
    userId: number,
    params: UserCreateRoomParams,
  ): Promise<UserCreateRoomResult> {
    if (this.currentRoom(userId) !== null) {
      throw new DomainError("conflict", `User ${userId} is already in a room`);
    }
    const compiledProfile = this.deps.profiles.get(params.profileId);
    const [, playerInfo] = await Promise.all([
      this.assertNotDeploying(),
      this.resolveUserPlayer(userId, params.hostDeckId, compiledProfile),
    ]);
    return { room: this.commitCreateRoom(playerInfo, params, compiledProfile) };
  }

  async createRoomFromGuest(
    params: GuestCreateRoomParams,
  ): Promise<GuestCreateRoomResult> {
    const compiledProfile = this.deps.profiles.get(params.profileId);
    const [, guest] = await Promise.all([
      this.assertNotDeploying(),
      this.resolveGuestPlayer(params, compiledProfile),
    ]);
    return {
      accessToken: guest.accessToken,
      playerId: guest.playerId,
      room: this.commitCreateRoom(guest.playerInfo, params, compiledProfile),
    };
  }

  private commitCreateRoom(
    playerInfo: PlayerInfo,
    params: CreateRoomParams,
    compiledProfile: CompiledProfile,
  ): RoomInfo {
    this.assertAcceptingRooms("Creating");
    if (this.currentRoom(playerInfo.id) !== null) {
      throw new DomainError(
        "conflict",
        `Player ${playerInfo.id} is already in a room`,
      );
    }

    const roomId = this.roomIdPool.shift();
    if (typeof roomId === "undefined") {
      throw new DomainError("internal", "no room available");
    }

    const hostWho: 0 | 1 =
      typeof params.hostFirst === "undefined"
        ? Math.random() > 0.5
          ? 0
          : 1
        : params.hostFirst
          ? 0
          : 1;

    const room = new Room(
      roomId,
      {
        hostWho,
        randomSeed: params.randomSeed,
        profile: compiledProfile.summary,
        initTotalActionTime: params.initTotalActionTime ?? 45,
        rerollTime: params.rerollTime ?? 40,
        roundTotalActionTime: params.roundTotalActionTime ?? 60,
        actionTime: params.actionTime ?? 25,
        watchable: params.watchable ?? false,
        private: params.private ?? false,
        allowGuest: params.allowGuest ?? true,
      },
      compiledProfile,
      new PlayerSession(playerInfo),
      IDLE_ROOM_TIMEOUT_MS,
      this.deps.tasks,
    );
    this.rooms.set(roomId, room);
    this.activePlayerRooms.set(playerInfo.id, room);
    console.log(`Room ${room.id} created, host is ${playerInfo.name}`);

    room.onStop((event) => {
      for (const player of room.getPlayers()) {
        if (this.activePlayerRooms.get(player.info.id) === room) {
          this.activePlayerRooms.delete(player.info.id);
        }
      }
      if (event.kind === "completed") {
        this.deps.archiver.archiveFinishedRoom({
          roomId: room.id,
          compiledProfile: room.compiledProfile,
          gameData: room.getSerializedStateLog(),
          game: event.game,
          players: event.players,
          endedAt: event.endedAt,
        });
      }
      this.deps.tasks.spawn(`room-cleanup:${room.id}`, async () => {
        const trackTask = this.roomTrackTasks.get(room);
        this.roomTrackTasks.delete(room);
        try {
          if (event.kind === "cancelled") {
            console.log(
              `Room ${room.id} stopped while waiting, removing immediately`,
            );
          } else {
            // Wait for any in-flight trackActiveRoom before removing the Redis entry, and untrack
            // immediately on completion so post-game retention never blocks deploys or new rooms.
            if (trackTask) {
              await trackTask;
            }
            await this.deps.coordinator.untrackActiveRoom(room.id);
            if (!this.isDraining) {
              const deploying = await this.deps.coordinator.isDeploying();
              const keepDuration =
                this.isDraining || deploying
                  ? DEPLOYING_ROOM_KEEP_MS
                  : FINISHED_ROOM_KEEP_MS;
              console.log(
                `Room ${room.id} stopped, status ${room.status}, keep it for ${keepDuration} ms`,
              );
              console.log(
                `Room ${room.id} game phase: ${event.game.state.phase}`,
              );
              await sleep(keepDuration, undefined, {
                signal: this.shutdownSignal,
              }).catch(() => {});
            }
          }
          console.log(`Room ${room.id} removed`);
        } finally {
          this.rooms.delete(room.id);
          this.roomIdPool.push(room.id);
          if (this.rooms.size === 0 && this.lifecycle.kind === "draining") {
            this.lifecycle.resolve();
          }
        }
      });
    });

    return room.getRoomInfo();
  }

  deleteRoom(playerId: PlayerId, roomId: number) {
    const room = this.requireRoom(roomId);
    if (room.status !== "waiting") {
      throw new DomainError(
        "conflict",
        `${roomId} has status ${room.status}, while only waiting room can be deleted`,
      );
    }
    if (room.getHost()?.info.id !== playerId) {
      throw new DomainError(
        "unauthorized",
        `You are not the host of room ${roomId}`,
      );
    }
    room.stop();
  }

  private assertJoinable(roomId: number, isGuest: boolean): Room {
    this.assertAcceptingRooms("Joining");
    const room = this.requireRoom(roomId);
    if (room.status !== "waiting") {
      throw new DomainError("conflict", `Room ${roomId} is not waiting`);
    }
    if (isGuest && !room.config.allowGuest) {
      throw new DomainError(
        "unauthorized",
        `Room ${roomId} does not allow guest`,
      );
    }
    return room;
  }

  private preflightJoin(isGuest: boolean, playerId: PlayerId, roomId: number) {
    const room = this.assertJoinable(roomId, isGuest);
    if (this.currentRoom(playerId) !== null) {
      throw new DomainError(
        "conflict",
        `Player ${playerId} is already in a room`,
      );
    }
    return room;
  }

  async joinRoomFromUser(userId: number, roomId: number, deckId: number) {
    const targetRoom = this.preflightJoin(false, userId, roomId);
    const playerInfo = await this.resolveUserPlayer(
      userId,
      deckId,
      targetRoom.compiledProfile,
    );
    const trackTask = this.commitJoinRoom(playerInfo, roomId);
    if (trackTask) {
      await trackTask;
    }
  }

  async joinRoomFromGuest(
    roomId: number,
    params: GuestJoinRoomParams,
  ): Promise<GuestJoinRoomResult> {
    const targetRoom = this.assertJoinable(roomId, true);
    const guest = await this.resolveGuestPlayer(
      params,
      targetRoom.compiledProfile,
    );
    const trackTask = this.commitJoinRoom(guest.playerInfo, roomId);
    if (trackTask) {
      await trackTask;
    }
    return { accessToken: guest.accessToken, playerId: guest.playerId };
  }

  private commitJoinRoom(
    playerInfo: PlayerInfo,
    roomId: number,
  ): Promise<void> | null {
    const room = this.preflightJoin(playerInfo.isGuest, playerInfo.id, roomId);
    room.joinAndStart(new PlayerSession(playerInfo), (error) => {
      this.deps.archiver.sendDebugLog("gameErrorLog", {
        em: inspect(error),
        ...room.getStateLog(),
      });
    });
    if (room.status !== "playing") {
      return null;
    }
    this.activePlayerRooms.set(playerInfo.id, room);
    const trackTask = this.deps.coordinator.trackActiveRoom(
      roomId,
      room.config,
    );
    this.roomTrackTasks.set(room, trackTask);
    this.deps.tasks.spawn(`redis-track:${roomId}`, () => trackTask);
    return trackTask;
  }

  prepareNotification(
    roomId: number,
    visitorPlayerId: PlayerId | null,
    watchingPlayerId: PlayerId,
  ): (clientSignal: AbortSignal) => AsyncIterable<SseFrame> {
    const room = this.requireRoom(roomId);
    const target = room.assertCanWatch(visitorPlayerId, watchingPlayerId);

    return (clientSignal) => {
      if (visitorPlayerId === watchingPlayerId && room.status !== "finished") {
        clientSignal.addEventListener(
          "abort",
          () => {
            if (room.status !== "finished") {
              console.warn(
                `Player ${visitorPlayerId} disconnected from room ${roomId} while game not finished (status=${room.status})`,
              );
            }
          },
          { once: true },
        );
      }
      return target.stream(room.signal, clientSignal);
    };
  }

  receivePlayerResponse(
    roomId: number,
    playerId: PlayerId,
    response: PlayerActionResponse,
  ) {
    const room = this.requireRoom(roomId);
    const player = room.getPlayerById(playerId);
    if (!player) {
      throw new DomainError("not_found", `Player ${playerId} not in room`);
    }
    player.receiveResponse(response);
  }

  receivePlayerGiveUp(roomId: number, playerId: PlayerId) {
    this.requireRoom(roomId).giveUp(playerId);
  }
}

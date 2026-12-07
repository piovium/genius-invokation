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
import type Redis from "ioredis";
import { createGuestId, signGuestToken } from "../auth";
import type { DecksModule } from "../decks";
import { verifyDeckForProfile } from "../decks/verify";
import { AppError } from "../http";
import type { MetricsCollector, RoomMetricsSnapshot } from "../metrics";
import type { ProfileRegistry } from "../profiles";
import type { UsersModule } from "../users";
import type { RoomArchiver } from "./archive";
import { PlayerSession } from "./player_session";
import { assertCanReadGameLog, assertCanWatch } from "./policy";
import { Room } from "./room";
import type {
  CreateRoomConfig,
  PlayerActionResponse,
  PlayerId,
  PlayerInfo,
  RoomInfo,
  SSEPayload,
} from "./types";

const BLOCKED_ROOM_IDS = new Set([8964]);
const IDLE_ROOM_TIMEOUT_MS = 5 * 60 * 1000;
const FINISHED_ROOM_KEEP_MS = 5 * 60 * 1000;
const DEPLOYING_ROOM_KEEP_MS = 60 * 1000;

export interface CreateRoomParams {
  hostFirst?: boolean;
  profileId?: string;
  initTotalActionTime?: number;
  rerollTime?: number;
  roundTotalActionTime?: number;
  actionTime?: number;
  randomSeed?: number;
  watchable?: boolean;
  private?: boolean;
  allowGuest?: boolean;
}

export interface UserCreateRoomParams extends CreateRoomParams {
  hostDeckId: number;
}

export interface GuestJoinRoomParams {
  name: string;
  deck: PlayerInfo["deck"];
  avatarUrl?: string | null;
}

export interface GuestCreateRoomParams
  extends CreateRoomParams, GuestJoinRoomParams {}

export interface RoomNotificationSubscription {
  readonly roomSignal: AbortSignal;
  connect(
    listener: (payload: SSEPayload) => void,
    clientSignal: AbortSignal,
  ): Promise<void>;
}

function toShuffled<T>(array: readonly T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i]!, result[j]!] = [result[j]!, result[i]!];
  }
  return result;
}

export class RoomManager {
  private readonly roomIdPool = toShuffled(
    Array.from({ length: 10000 }, (_, i) => i).filter(
      (id) => !BLOCKED_ROOM_IDS.has(id),
    ),
  );
  private readonly rooms = new Map<number, Room>();
  private readonly idleAborts = new Map<number, AbortController>();
  private shutdownResolvers: PromiseWithResolvers<void> | null = null;

  constructor(
    private readonly deps: {
      readonly profiles: ProfileRegistry;
      readonly users: UsersModule;
      readonly decks: DecksModule;
      readonly metrics: MetricsCollector;
      readonly redis: Redis | null;
      readonly archiver: RoomArchiver;
      readonly jwtSecret: string;
    },
  ) {
    deps.metrics.setRoomMetricsProvider(() => this.getMetricsSnapshot());
  }

  async waitForShutdown() {
    console.log(`Waiting for ${this.rooms.size} rooms to stop...`);
    if (!this.shutdownResolvers && this.rooms.size !== 0) {
      this.shutdownResolvers = Promise.withResolvers();
    }
    await this.shutdownResolvers?.promise;
  }

  getMetricsSnapshot(): RoomMetricsSnapshot {
    const snapshot: RoomMetricsSnapshot = {
      activeRooms: 0,
      roomPlayers: 0,
      roomsByStatus: {
        waiting: 0,
        playing: 0,
        finished: 0,
      },
    };
    for (const room of this.rooms.values()) {
      switch (room.status) {
        case "waiting":
        case "playing":
          snapshot.roomsByStatus[room.status]++;
          snapshot.activeRooms++;
          snapshot.roomPlayers += room.getPlayers().length;
          break;
        case "finished":
          snapshot.roomsByStatus.finished++;
          break;
      }
    }
    return snapshot;
  }

  private requireRoom(roomId: number): Room {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new AppError(404, "Room not found");
    }
    return room;
  }

  currentRoom(playerId: PlayerId): RoomInfo | null {
    for (const room of this.rooms.values()) {
      if (room.status === "finished") {
        continue;
      }
      if (room.getPlayers().some((player) => player.info.id === playerId)) {
        return room.getRoomInfo();
      }
    }
    return null;
  }

  getRoom(roomId: number): RoomInfo {
    return this.requireRoom(roomId).getRoomInfo();
  }

  getAllRooms(guest: boolean): RoomInfo[] {
    const result: RoomInfo[] = [];
    for (const room of this.rooms.values()) {
      if (room.status === "finished" || room.config.private) {
        continue;
      }
      if (guest && !room.config.allowGuest) {
        continue;
      }
      result.push(room.getRoomInfo());
    }
    return result;
  }

  getRoomGameLog(playerId: PlayerId, roomId: number) {
    const room = this.requireRoom(roomId);
    assertCanReadGameLog(room, playerId);
    return room.getStateLog();
  }

  private async resolveUserPlayer(
    userId: number,
    deckId: number,
  ): Promise<PlayerInfo> {
    const [user, deck] = await Promise.all([
      this.deps.users.findById(userId),
      this.deps.decks.getDeck(userId, deckId),
    ]);
    if (!user) {
      throw new AppError(404, `User ${userId} not found`);
    }
    if (!deck) {
      throw new AppError(404, `Deck ${deckId} not found`);
    }
    return {
      isGuest: false,
      id: userId,
      name: user.name ?? user.login,
      deck,
    };
  }

  async createRoomFromUser(userId: number, params: UserCreateRoomParams) {
    if (this.currentRoom(userId) !== null) {
      throw new AppError(409, `User ${userId} is already in a room`);
    }
    const playerInfo = await this.resolveUserPlayer(userId, params.hostDeckId);
    const room = await this.createRoom(playerInfo, params);
    return { room };
  }

  async createRoomFromGuest(params: GuestCreateRoomParams) {
    const playerId = createGuestId();
    const playerInfo: PlayerInfo = {
      isGuest: true,
      id: playerId,
      name: params.name,
      deck: params.deck,
      avatarUrl: params.avatarUrl,
    };
    const [room, accessToken] = await Promise.all([
      this.createRoom(playerInfo, params),
      signGuestToken(playerId, this.deps.jwtSecret),
    ]);
    return { accessToken, playerId, room };
  }

  private async createRoom(
    playerInfo: PlayerInfo,
    params: CreateRoomParams,
  ): Promise<RoomInfo> {
    const deploying = (await this.deps.redis?.get("meta:deploying")) ?? null;
    if (this.shutdownResolvers || deploying !== null) {
      throw new AppError(
        409,
        "Creating room is disabled now; we are planning a maintenance",
      );
    }

    const compiledProfile = this.deps.profiles.get(params.profileId);
    await verifyDeckForProfile(playerInfo.deck, compiledProfile);

    const roomId = this.roomIdPool.pop();
    if (typeof roomId === "undefined") {
      throw new AppError(500, "no room available");
    }

    const hostWho: 0 | 1 =
      typeof params.hostFirst === "undefined"
        ? Math.random() > 0.5
          ? 0
          : 1
        : params.hostFirst
          ? 0
          : 1;

    const roomConfig: CreateRoomConfig = {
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
    };

    const room = new Room(
      roomId,
      roomConfig,
      compiledProfile,
      new PlayerSession(playerInfo),
    );
    this.rooms.set(roomId, room);
    this.deps.metrics.incrementCreatedRooms();
    console.log(`Room ${room.id} created, host is ${playerInfo.name}`);

    room.onStop(({ game, wasWaiting }) => {
      this.cancelIdleStop(room.id);
      if (game) {
        this.deps.metrics.incrementFinishedRooms();
        this.deps.archiver.archiveFinishedRoom(room, game);
      }
      void this.cleanupStoppedRoom(room, game?.state.phase, wasWaiting);
    });

    this.scheduleIdleStop(room);
    return room.getRoomInfo();
  }

  private scheduleIdleStop(room: Room) {
    const idleAbort = new AbortController();
    this.idleAborts.set(room.id, idleAbort);
    const signal = AbortSignal.any([room.signal, idleAbort.signal]);
    void sleep(IDLE_ROOM_TIMEOUT_MS, undefined, { signal })
      .then(() => {
        if (room.status === "waiting") {
          room.stop();
        }
      })
      .catch(() => {})
      .finally(() => {
        if (this.idleAborts.get(room.id) === idleAbort) {
          this.idleAborts.delete(room.id);
        }
      });
  }

  private cancelIdleStop(roomId: number) {
    this.idleAborts.get(roomId)?.abort();
    this.idleAborts.delete(roomId);
  }

  private async cleanupStoppedRoom(
    room: Room,
    phase: string | undefined,
    wasWaiting: boolean,
  ) {
    if (wasWaiting) {
      console.log(`Room ${room.id} stopped while waiting, removing immediately`);
    } else {
      const deploying = (await this.deps.redis?.get("meta:deploying")) ?? null;
      const keepDuration =
        this.shutdownResolvers || deploying
          ? DEPLOYING_ROOM_KEEP_MS
          : FINISHED_ROOM_KEEP_MS;
      console.log(
        `Room ${room.id} stopped, status ${room.status}, keep it for ${keepDuration} ms`,
      );
      console.log(`Room ${room.id} game phase: ${phase}`);
      await sleep(keepDuration);
    }

    console.log(`Room ${room.id} removed`);
    await this.deps.redis?.hdel("meta:active_rooms", String(room.id));
    this.rooms.delete(room.id);
    this.roomIdPool.push(room.id);
    if (this.rooms.size === 0) {
      this.shutdownResolvers?.resolve();
    }
  }

  deleteRoom(playerId: PlayerId, roomId: number) {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new AppError(404, `Room ${roomId} not found`);
    }
    if (room.status !== "waiting") {
      throw new AppError(
        409,
        `${roomId} has status ${room.status}, while only waiting room can be deleted`,
      );
    }
    if (room.getHost()?.info.id !== playerId) {
      throw new AppError(401, `You are not the host of room ${roomId}`);
    }
    room.stop();
  }

  async joinRoomFromUser(userId: number, roomId: number, deckId: number) {
    const playerInfo = await this.resolveUserPlayer(userId, deckId);
    await this.joinRoom(playerInfo, roomId);
  }

  async joinRoomFromGuest(roomId: number, params: GuestJoinRoomParams) {
    const playerId = createGuestId();
    const playerInfo: PlayerInfo = {
      isGuest: true,
      id: playerId,
      name: params.name,
      deck: params.deck,
      avatarUrl: params.avatarUrl,
    };
    await this.joinRoom(playerInfo, roomId);
    const accessToken = await signGuestToken(playerId, this.deps.jwtSecret);
    return { accessToken, playerId };
  }

  private async joinRoom(playerInfo: PlayerInfo, roomId: number) {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new AppError(404, `Room ${roomId} not found`);
    }
    if (room.status !== "waiting") {
      throw new AppError(409, `Room ${roomId} is not waiting`);
    }
    if (playerInfo.isGuest && !room.config.allowGuest) {
      throw new AppError(401, `Room ${roomId} does not allow guest`);
    }
    if (this.currentRoom(playerInfo.id) !== null) {
      throw new AppError(409, `Player ${playerInfo.id} is already in a room`);
    }

    await verifyDeckForProfile(playerInfo.deck, room.compiledProfile);

    room.joinAndStart(new PlayerSession(playerInfo), (error) => {
      this.deps.archiver.sendDebugLog("gameErrorLog", {
        em: inspect(error),
        ...room.getStateLog(),
      });
    });
    this.cancelIdleStop(roomId);

    try {
      await this.deps.redis?.hset(
        "meta:active_rooms",
        String(roomId),
        JSON.stringify(room.config),
      );
      await this.deps.redis?.hexpire(
        "meta:active_rooms",
        60 * 60,
        "FIELDS",
        1,
        String(roomId),
      );
    } catch (error) {
      console.warn(
        `Failed to update meta:active_rooms for room ${room.id}: ${error}`,
      );
    }
    this.deps.metrics.incrementStartedRooms();
  }

  prepareNotification(
    roomId: number,
    visitorPlayerId: PlayerId | null,
    watchingPlayerId: PlayerId,
  ): RoomNotificationSubscription {
    const room = this.requireRoom(roomId);
    const target = assertCanWatch(room, visitorPlayerId, watchingPlayerId);

    return {
      roomSignal: room.signal,
      connect(
        listener: (payload: SSEPayload) => void,
        clientSignal: AbortSignal,
      ) {
        const signal = AbortSignal.any([room.signal, clientSignal]);
        if (signal.aborted) {
          return Promise.resolve();
        }
        const done = Promise.withResolvers<void>();
        const unsubscribe = target.subscribe(listener, signal);
        signal.addEventListener(
          "abort",
          () => {
            unsubscribe();
            if (
              visitorPlayerId === watchingPlayerId &&
              room.status !== "finished"
            ) {
              console.warn(
                `Player ${visitorPlayerId} disconnected from room ${roomId} while game not finished (status=${room.status})`,
              );
            }
            done.resolve();
          },
          { once: true },
        );
        return done.promise;
      },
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
      throw new AppError(404, `Player ${playerId} not in room`);
    }
    player.receiveResponse(response);
  }

  receivePlayerGiveUp(roomId: number, playerId: PlayerId) {
    this.requireRoom(roomId).giveUp(playerId);
  }
}

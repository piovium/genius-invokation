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
import type { Deck } from "@gi-tcg/typings";
import type { DeployCoordinator } from "../coordination";
import type { DeckWithDeckModel } from "../decks";
import { verifyDeckForProfile } from "../decks/verify";
import { DomainError } from "../errors";
import {
  asRoomId,
  createGuestId,
  type DeckId,
  type GuestId,
  type PlayerId,
  type RoomId,
  type UserId,
} from "../ids";
import type { MetricsCollector, RoomMetricsSnapshot } from "../metrics";
import type { ProfileRegistry } from "../profiles";
import type { CompiledProfile } from "../profiles/types";
import type { UserInfo } from "../users";
import type { RoomArchiver } from "./archive";
import { PlayerSession } from "./player_session";
import { assertCanReadGameLog, assertCanWatch } from "./policy";
import { Room } from "./room";
import type {
  CreateRoomConfig,
  PlayerActionResponse,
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
  hostDeckId: DeckId;
}

export interface GuestJoinRoomParams {
  name: string;
  deck: Deck;
  avatarUrl?: string | null;
}

export interface GuestCreateRoomParams
  extends CreateRoomParams, GuestJoinRoomParams {}

export interface RoomManagerDeps {
  readonly profiles: Pick<ProfileRegistry, "get">;
  readonly findUser: (id: UserId) => Promise<UserInfo | null>;
  readonly findDeck: (
    userId: UserId,
    deckId: DeckId,
  ) => Promise<DeckWithDeckModel | null>;
  readonly coordinator: DeployCoordinator;
  readonly metrics: Pick<
    MetricsCollector,
    | "setRoomMetricsProvider"
    | "incrementCreatedRooms"
    | "incrementStartedRooms"
    | "incrementFinishedRooms"
  >;
  readonly archiver: RoomArchiver;
  readonly signGuestToken: (guestId: GuestId) => Promise<string>;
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
    Array.from({ length: 10000 }, (_, i) => i)
      .filter((id) => !BLOCKED_ROOM_IDS.has(id))
      .map(asRoomId),
  );
  private readonly rooms = new Map<RoomId, Room>();
  private readonly idleAborts = new Map<RoomId, AbortController>();
  private shutdownResolvers: PromiseWithResolvers<void> | null = null;

  constructor(private readonly deps: RoomManagerDeps) {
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

  private requireRoom(roomId: RoomId): Room {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new DomainError("not_found", "Room not found");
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

  getRoom(roomId: RoomId): RoomInfo {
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

  getRoomGameLog(playerId: PlayerId, roomId: RoomId) {
    const room = this.requireRoom(roomId);
    assertCanReadGameLog(room, playerId);
    return room.getStateLog();
  }

  private async resolveUserRecord(userId: UserId, deckId: DeckId) {
    const [user, deck] = await Promise.all([
      this.deps.findUser(userId),
      this.deps.findDeck(userId, deckId),
    ]);
    if (!user) {
      throw new DomainError("not_found", `User ${userId} not found`);
    }
    if (!deck) {
      throw new DomainError("not_found", `Deck ${deckId} not found`);
    }
    return {
      isGuest: false as const,
      id: userId,
      name: user.name ?? user.login,
      rawDeck: deck,
    };
  }

  async createRoomFromUser(userId: UserId, params: UserCreateRoomParams) {
    if (this.currentRoom(userId) !== null) {
      throw new DomainError("conflict", `User ${userId} is already in a room`);
    }
    const [deploying, compiledProfile, record] = await Promise.all([
      this.deps.coordinator.isDeploying(),
      Promise.resolve(this.deps.profiles.get(params.profileId)),
      this.resolveUserRecord(userId, params.hostDeckId),
    ]);
    if (deploying) {
      throw new DomainError(
        "conflict",
        "Creating room is disabled now; we are planning a maintenance",
      );
    }
    const verifiedDeck = await verifyDeckForProfile(
      record.rawDeck,
      compiledProfile,
    );
    const room = this.commitCreateRoom(
      {
        isGuest: false,
        id: record.id,
        name: record.name,
        deck: verifiedDeck,
      },
      params,
      compiledProfile,
    );
    return { room };
  }

  async createRoomFromGuest(params: GuestCreateRoomParams) {
    const compiledProfile = this.deps.profiles.get(params.profileId);
    const [deploying, verifiedDeck] = await Promise.all([
      this.deps.coordinator.isDeploying(),
      verifyDeckForProfile(params.deck, compiledProfile),
    ]);
    if (deploying) {
      throw new DomainError(
        "conflict",
        "Creating room is disabled now; we are planning a maintenance",
      );
    }
    const playerId = createGuestId();
    const accessToken = await this.deps.signGuestToken(playerId);
    const room = this.commitCreateRoom(
      {
        isGuest: true,
        id: playerId,
        name: params.name,
        deck: verifiedDeck,
        avatarUrl: params.avatarUrl,
      },
      params,
      compiledProfile,
    );
    return { accessToken, playerId, room };
  }

  // 纯同步临界区：最后一个 await 之后不可再让出事件循环，消除建房 TOCTOU 竞态
  private commitCreateRoom(
    playerInfo: PlayerInfo,
    params: CreateRoomParams,
    compiledProfile: CompiledProfile,
  ): RoomInfo {
    if (this.shutdownResolvers) {
      throw new DomainError(
        "conflict",
        "Creating room is disabled now; we are planning a maintenance",
      );
    }
    if (this.currentRoom(playerInfo.id) !== null) {
      throw new DomainError(
        "conflict",
        `Player ${playerInfo.id} is already in a room`,
      );
    }

    const roomId = this.roomIdPool.pop();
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

  private cancelIdleStop(roomId: RoomId) {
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
      const deploying = await this.deps.coordinator.isDeploying();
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
    await this.deps.coordinator.untrackActiveRoom(room.id);
    this.rooms.delete(room.id);
    this.roomIdPool.push(room.id);
    if (this.rooms.size === 0) {
      this.shutdownResolvers?.resolve();
    }
  }

  deleteRoom(playerId: PlayerId, roomId: RoomId) {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new DomainError("not_found", `Room ${roomId} not found`);
    }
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

  private preflightJoin(isGuest: boolean, playerId: PlayerId, roomId: RoomId) {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new DomainError("not_found", `Room ${roomId} not found`);
    }
    if (room.status !== "waiting") {
      throw new DomainError("conflict", `Room ${roomId} is not waiting`);
    }
    if (isGuest && !room.config.allowGuest) {
      throw new DomainError(
        "unauthorized",
        `Room ${roomId} does not allow guest`,
      );
    }
    if (this.currentRoom(playerId) !== null) {
      throw new DomainError(
        "conflict",
        `Player ${playerId} is already in a room`,
      );
    }
    return room;
  }

  async joinRoomFromUser(userId: UserId, roomId: RoomId, deckId: DeckId) {
    const targetRoom = this.preflightJoin(false, userId, roomId);
    const record = await this.resolveUserRecord(userId, deckId);
    const verifiedDeck = await verifyDeckForProfile(
      record.rawDeck,
      targetRoom.compiledProfile,
    );
    const room = this.commitJoinRoom(
      {
        isGuest: false,
        id: record.id,
        name: record.name,
        deck: verifiedDeck,
      },
      roomId,
    );
    await this.deps.coordinator.trackActiveRoom(roomId, room.config);
  }

  async joinRoomFromGuest(roomId: RoomId, params: GuestJoinRoomParams) {
    const playerId = createGuestId();
    const targetRoom = this.preflightJoin(true, playerId, roomId);
    const [verifiedDeck, accessToken] = await Promise.all([
      verifyDeckForProfile(params.deck, targetRoom.compiledProfile),
      this.deps.signGuestToken(playerId),
    ]);
    const room = this.commitJoinRoom(
      {
        isGuest: true,
        id: playerId,
        name: params.name,
        deck: verifiedDeck,
        avatarUrl: params.avatarUrl,
      },
      roomId,
    );
    await this.deps.coordinator.trackActiveRoom(roomId, room.config);
    return { accessToken, playerId };
  }

  // 纯同步临界区：重验房态与占位不变量并立即完成开局迁移
  private commitJoinRoom(playerInfo: PlayerInfo, roomId: RoomId): Room {
    const room = this.preflightJoin(playerInfo.isGuest, playerInfo.id, roomId);
    room.joinAndStart(new PlayerSession(playerInfo), (error) => {
      this.deps.archiver.sendDebugLog("gameErrorLog", {
        em: inspect(error),
        ...room.getStateLog(),
      });
    });
    this.cancelIdleStop(roomId);
    this.deps.metrics.incrementStartedRooms();
    return room;
  }

  prepareNotification(
    roomId: RoomId,
    visitorPlayerId: PlayerId | null,
    watchingPlayerId: PlayerId,
  ): (clientSignal: AbortSignal) => AsyncIterable<SSEPayload> {
    const room = this.requireRoom(roomId);
    const target = assertCanWatch(room, visitorPlayerId, watchingPlayerId);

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
    roomId: RoomId,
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

  receivePlayerGiveUp(roomId: RoomId, playerId: PlayerId) {
    this.requireRoom(roomId).giveUp(playerId);
  }
}

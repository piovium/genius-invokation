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
import type { DeployCoordinator } from "../coordination.ts";
import type { DeckWithDeckModel } from "../decks/index.ts";
import { verifyDeckForProfile } from "../decks/verify.ts";
import { DomainError } from "../errors.ts";
import {
  asRoomId,
  createGuestId,
  type DeckId,
  type GuestId,
  type PlayerId,
  type RoomId,
  type UserId,
} from "../ids.ts";
import type { MetricsCollector, RoomMetricsSnapshot } from "../metrics.ts";
import type { ProfileRegistry } from "../profiles/index.ts";
import type { CompiledProfile } from "../profiles/types.ts";
import type { UserInfo } from "../users.ts";
import type { RoomArchiver } from "./archive.ts";
import { PlayerSession } from "./player_session.ts";
import { assertCanReadGameLog, assertCanWatch } from "./policy.ts";
import { Room } from "./room.ts";
import type {
  CreateRoomConfig,
  CreateRoomParams,
  GuestCreateRoomParams,
  GuestJoinRoomParams,
  PlayerActionResponse,
  PlayerInfo,
  RoomInfo,
  UserCreateRoomParams,
} from "./types.ts";

const BLOCKED_ROOM_IDS = new Set([8964]);
const IDLE_ROOM_TIMEOUT_MS = 5 * 60 * 1000;
const FINISHED_ROOM_KEEP_MS = 5 * 60 * 1000;
const DEPLOYING_ROOM_KEEP_MS = 60 * 1000;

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
  private readonly deps: RoomManagerDeps;
  private readonly roomIdPool = toShuffled(
    Array.from({ length: 10000 }, (_, i) => i)
      .filter((id) => !BLOCKED_ROOM_IDS.has(id))
      .map(asRoomId),
  );
  private readonly rooms = new Map<RoomId, Room>();
  private readonly activePlayerRooms = new Map<PlayerId, Room>();
  private readonly idleAborts = new Map<RoomId, AbortController>();
  private readonly shutdownAbort = new AbortController();
  private shutdownResolvers: PromiseWithResolvers<void> | null = null;

  constructor(deps: RoomManagerDeps) {
    this.deps = deps;
    deps.metrics.setRoomMetricsProvider(() => this.getMetricsSnapshot());
  }

  async waitForShutdown() {
    console.log(`Waiting for ${this.rooms.size} rooms to stop...`);
    this.shutdownAbort.abort();
    if (!this.shutdownResolvers && this.rooms.size !== 0) {
      this.shutdownResolvers = Promise.withResolvers();
    }
    await this.shutdownResolvers?.promise;
  }

  getMetricsSnapshot(): RoomMetricsSnapshot {
    const snapshot: RoomMetricsSnapshot = {
      activeRooms: 0,
      roomPlayers: 0,
      roomsByStatus: { waiting: 0, playing: 0, finished: 0 },
    };
    for (const room of this.rooms.values()) {
      snapshot.roomsByStatus[room.status]++;
      if (room.status !== "finished") {
        snapshot.activeRooms++;
        snapshot.roomPlayers += room.getPlayers().length;
      }
    }
    return snapshot;
  }

  private requireRoom(roomId: RoomId): Room {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new DomainError("not_found", `Room ${roomId} not found`);
    }
    return room;
  }

  currentRoom(playerId: PlayerId): RoomInfo | null {
    return this.activePlayerRooms.get(playerId)?.getRoomInfo() ?? null;
  }

  getRoom(roomId: RoomId): RoomInfo {
    return this.requireRoom(roomId).getRoomInfo();
  }

  getAllRooms(guest: boolean): RoomInfo[] {
    return [...this.rooms.values()]
      .filter(
        (room) =>
          room.status !== "finished" &&
          !room.config.private &&
          (!guest || room.config.allowGuest),
      )
      .map((room) => room.getRoomInfo());
  }

  getRoomGameLog(playerId: PlayerId, roomId: RoomId) {
    const room = this.requireRoom(roomId);
    assertCanReadGameLog(room, playerId);
    return room.getStateLog();
  }

  private async resolveUserPlayer(
    userId: UserId,
    deckId: DeckId,
    compiledProfile: CompiledProfile,
  ): Promise<PlayerInfo> {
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
      isGuest: false,
      id: userId,
      name: user.name ?? user.login,
      deck: await verifyDeckForProfile(deck, compiledProfile),
    };
  }

  private async resolveGuestPlayer(
    params: GuestJoinRoomParams,
    compiledProfile: CompiledProfile,
  ) {
    const playerId = createGuestId();
    const [deck, accessToken] = await Promise.all([
      verifyDeckForProfile(params.deck, compiledProfile),
      this.deps.signGuestToken(playerId),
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

  private async assertNotDeploying() {
    if (await this.deps.coordinator.isDeploying()) {
      throw new DomainError(
        "conflict",
        "Creating room is disabled now; we are planning a maintenance",
      );
    }
  }

  async createRoomFromUser(userId: UserId, params: UserCreateRoomParams) {
    if (this.currentRoom(userId) !== null) {
      throw new DomainError("conflict", `User ${userId} is already in a room`);
    }
    const compiledProfile = this.deps.profiles.get(params.profileId);
    const [, playerInfo] = await Promise.all([
      this.assertNotDeploying(),
      this.resolveUserPlayer(userId, params.hostDeckId, compiledProfile),
    ]);
    return {
      room: this.commitCreateRoom(playerInfo, params, compiledProfile),
    };
  }

  async createRoomFromGuest(params: GuestCreateRoomParams) {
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

  // Synchronous critical section: no await after final checks to prevent create-room TOCTOU races.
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

    const roomId = this.roomIdPool.at(-1);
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
    this.roomIdPool.pop();
    this.rooms.set(roomId, room);
    this.activePlayerRooms.set(playerInfo.id, room);
    this.deps.metrics.incrementCreatedRooms();
    console.log(`Room ${room.id} created, host is ${playerInfo.name}`);

    room.onStop(({ game, wasWaiting }) => {
      this.cancelIdleStop(room.id);
      for (const player of room.getPlayers()) {
        if (this.activePlayerRooms.get(player.info.id) === room) {
          this.activePlayerRooms.delete(player.info.id);
        }
      }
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
    } else if (!this.shutdownAbort.signal.aborted) {
      const deploying = await this.deps.coordinator.isDeploying();
      const keepDuration =
        this.shutdownAbort.signal.aborted || deploying
          ? DEPLOYING_ROOM_KEEP_MS
          : FINISHED_ROOM_KEEP_MS;
      console.log(
        `Room ${room.id} stopped, status ${room.status}, keep it for ${keepDuration} ms`,
      );
      console.log(`Room ${room.id} game phase: ${phase}`);
      await sleep(keepDuration, undefined, {
        signal: this.shutdownAbort.signal,
      }).catch(() => {});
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

  private assertJoinable(roomId: RoomId, isGuest: boolean): Room {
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

  private preflightJoin(isGuest: boolean, playerId: PlayerId, roomId: RoomId) {
    const room = this.assertJoinable(roomId, isGuest);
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
    const playerInfo = await this.resolveUserPlayer(
      userId,
      deckId,
      targetRoom.compiledProfile,
    );
    const room = this.commitJoinRoom(playerInfo, roomId);
    await this.deps.coordinator.trackActiveRoom(roomId, room.config);
  }

  async joinRoomFromGuest(roomId: RoomId, params: GuestJoinRoomParams) {
    const targetRoom = this.assertJoinable(roomId, true);
    const guest = await this.resolveGuestPlayer(
      params,
      targetRoom.compiledProfile,
    );
    const room = this.commitJoinRoom(guest.playerInfo, roomId);
    await this.deps.coordinator.trackActiveRoom(roomId, room.config);
    return { accessToken: guest.accessToken, playerId: guest.playerId };
  }

  // Synchronous critical section: re-check room/seat invariants and start immediately.
  private commitJoinRoom(playerInfo: PlayerInfo, roomId: RoomId): Room {
    const room = this.preflightJoin(playerInfo.isGuest, playerInfo.id, roomId);
    room.joinAndStart(new PlayerSession(playerInfo), (error) => {
      this.deps.archiver.sendDebugLog("gameErrorLog", {
        em: inspect(error),
        ...room.getStateLog(),
      });
    });
    this.activePlayerRooms.set(playerInfo.id, room);
    this.cancelIdleStop(roomId);
    this.deps.metrics.incrementStartedRooms();
    return room;
  }

  prepareNotification(
    roomId: RoomId,
    visitorPlayerId: PlayerId | null,
    watchingPlayerId: PlayerId,
  ): (clientSignal: AbortSignal) => AsyncIterable<string> {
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

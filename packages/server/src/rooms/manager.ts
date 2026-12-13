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
import type { Game as InternalGame } from "@gi-tcg/core";
import type { Deck } from "@gi-tcg/typings";
import {
  DeckVerificationError,
  verifyDeckForProfile,
} from "../decks/verification.ts";
import { httpError } from "../errors.ts";
import type { RoomMetricsSnapshot } from "../metrics.ts";
import type { ProfileRegistry } from "../profiles/registry.ts";
import type { CompiledProfile } from "../profiles/types.ts";
import { Player } from "./player.ts";
import { Room } from "./room.ts";
import {
  RoomStatus,
  type CreateRoomConfig,
  type CreateRoomOptions,
  type PlayerId,
  type PlayerInfo,
  type RoomInfo,
  type SSEPayload,
} from "./types.ts";

const BLOCKED_ROOM_IDS = new Set([8964]);
const IDLE_ROOM_TIMEOUT_MS = 5 * 60 * 1000;

export interface RoomManagerHooks {
  readonly isDeploying?: () => Promise<boolean>;
  readonly onRoomCreated?: (room: Room) => void;
  readonly onRoomStarted?: (room: Room) => Promise<void> | void;
  readonly onRoomFinished?: (room: Room, game: InternalGame) => void;
  readonly onRoomRemoved?: (room: Room) => Promise<void> | void;
  readonly onGameError?: (payload: unknown) => void;
}

export class RoomManager {
  readonly #profiles: ProfileRegistry;
  readonly #hooks: RoomManagerHooks;
  readonly #roomIdPool = toShuffled(
    Array.from({ length: 10000 }, (_, i) => i).filter(
      (id) => !BLOCKED_ROOM_IDS.has(id),
    ),
  );
  readonly #rooms = new Map<number, Room>();
  #shutdownResolvers: PromiseWithResolvers<void> | null = null;

  constructor(profiles: ProfileRegistry, hooks: RoomManagerHooks = {}) {
    this.#profiles = profiles;
    this.#hooks = hooks;
  }

  async waitForShutdown() {
    console.log(`Waiting for ${this.#rooms.size} rooms to stop...`);
    if (!this.#shutdownResolvers && this.#rooms.size !== 0) {
      this.#shutdownResolvers = Promise.withResolvers();
    }
    await this.#shutdownResolvers?.promise;
  }

  currentRoom(playerId: PlayerId): RoomInfo | null {
    for (const room of this.#rooms.values()) {
      if (room.status === RoomStatus.Finished) {
        continue;
      }
      if (
        room.getPlayers().some((player) => player.playerInfo.id === playerId)
      ) {
        return room.getRoomInfo();
      }
    }
    return null;
  }

  getMetricsSnapshot(): RoomMetricsSnapshot {
    const snapshot: RoomMetricsSnapshot = {
      activeRooms: 0,
      roomPlayers: 0,
      roomsByStatus: { waiting: 0, playing: 0, finished: 0 },
    };
    for (const room of this.#rooms.values()) {
      if (room.status === RoomStatus.Finished) {
        snapshot.roomsByStatus.finished++;
      } else {
        snapshot.roomsByStatus[room.status]++;
        snapshot.activeRooms++;
        snapshot.roomPlayers += room.getPlayers().length;
      }
    }
    return snapshot;
  }

  async createRoom(
    playerInfo: PlayerInfo,
    options: CreateRoomOptions,
  ): Promise<RoomInfo> {
    if (!playerInfo.isGuest && this.currentRoom(playerInfo.id) !== null) {
      throw httpError(409, `User ${playerInfo.id} is already in a room`);
    }
    if (this.#shutdownResolvers || (await this.#hooks.isDeploying?.())) {
      throw httpError(
        409,
        "Creating room is disabled now; we are planning a maintenance",
      );
    }

    const hostWho: 0 | 1 =
      typeof options.hostFirst === "undefined"
        ? Math.random() > 0.5
          ? 0
          : 1
        : options.hostFirst
          ? 0
          : 1;

    const compiledProfile = this.#profiles.get(options.profileId);
    const roomConfig: CreateRoomConfig = {
      hostWho,
      randomSeed: options.randomSeed,
      profile: compiledProfile.summary,
      initTotalActionTime: options.initTotalActionTime ?? 45,
      rerollTime: options.rerollTime ?? 40,
      roundTotalActionTime: options.roundTotalActionTime ?? 60,
      actionTime: options.actionTime ?? 25,
      watchable: options.watchable ?? false,
      private: options.private ?? false,
      allowGuest: options.allowGuest ?? true,
    };

    await assertDeckValidForProfile(playerInfo.deck, compiledProfile);

    const roomId = this.#roomIdPool[0];
    if (typeof roomId === "undefined") {
      throw httpError(500, "no room available");
    }
    const room = new Room(
      roomId,
      roomConfig,
      compiledProfile,
      this.#hooks.onGameError,
    );
    this.#rooms.set(roomId, room);
    this.#roomIdPool.shift();
    this.#hooks.onRoomCreated?.(room);
    console.log(`Room ${room.id} created, host is ${playerInfo.name}`);

    // 闲置五分钟后自动关闭未开始的房间
    const idleTimer = setTimeout(() => {
      if (room.status === RoomStatus.Waiting) {
        room.stop();
      }
    }, IDLE_ROOM_TIMEOUT_MS);

    room.onStop(async (stoppedRoom, game) => {
      clearTimeout(idleTimer);
      if (game) {
        this.#hooks.onRoomFinished?.(stoppedRoom, game);
      }
      const deploying = Boolean(await this.#hooks.isDeploying?.());
      const keepRoomDuration =
        (this.#shutdownResolvers || deploying ? 1 : 5) * 60 * 1000;
      console.log(
        `Room ${stoppedRoom.id} stopped, status ${stoppedRoom.status}, keep it for ${keepRoomDuration} ms`,
      );
      console.log(`Room ${stoppedRoom.id} game phase: ${game?.state.phase}`);
      if (stoppedRoom.status !== RoomStatus.Waiting) {
        await new Promise((resolve) => setTimeout(resolve, keepRoomDuration));
      }
      console.log(`Room ${stoppedRoom.id} removed`);
      await this.#hooks.onRoomRemoved?.(stoppedRoom);

      this.#rooms.delete(stoppedRoom.id);
      this.#roomIdPool.push(stoppedRoom.id);
      if (this.#rooms.size === 0) {
        this.#shutdownResolvers?.resolve();
      }
    });

    room.setHost(new Player(playerInfo));
    return room.getRoomInfo();
  }

  async joinRoom(playerInfo: PlayerInfo, roomId: number) {
    const room = this.#requireRoom(roomId, `Room ${roomId} not found`);
    if (room.status !== RoomStatus.Waiting) {
      throw httpError(409, `Room ${roomId} is not waiting`);
    }
    if (playerInfo.isGuest && !room.config.allowGuest) {
      throw httpError(401, `Room ${roomId} does not allow guest`);
    }
    if (this.currentRoom(playerInfo.id) !== null) {
      throw httpError(409, `Player ${playerInfo.id} is already in a room`);
    }

    await assertDeckValidForProfile(playerInfo.deck, room.compiledProfile);

    room.setParticipant(new Player(playerInfo));
    room.start();
    await this.#hooks.onRoomStarted?.(room);
  }

  deleteRoom(playerId: PlayerId, roomId: number) {
    const room = this.#requireRoom(roomId, `Room ${roomId} not found`);
    if (room.status !== RoomStatus.Waiting) {
      throw httpError(
        409,
        `${roomId} has status ${room.status}, while only waiting room can be deleted`,
      );
    }
    if (room.getHost()?.playerInfo.id !== playerId) {
      throw httpError(401, `You are not the host of room ${roomId}`);
    }
    room.stop();
  }

  getRoom(roomId: number): RoomInfo {
    return this.#requireRoom(roomId).getRoomInfo();
  }

  getRoomGameLog(playerId: PlayerId, roomId: number) {
    const room = this.#requireRoom(roomId);
    if (room.status !== RoomStatus.Finished) {
      throw httpError(409, `Room ${roomId} is not finished`);
    }
    if (
      room.config.watchable ||
      room.getPlayers().some((p) => p.playerInfo.id === playerId)
    ) {
      return room.getStateLog();
    }
    throw httpError(
      401,
      `Room ${roomId} is not watchable, and you are not in the room`,
    );
  }

  getAllRooms(guest: boolean): RoomInfo[] {
    return [...this.#rooms.values()]
      .filter(
        (room) =>
          room.status !== RoomStatus.Finished &&
          !room.config.private &&
          (!guest || room.config.allowGuest),
      )
      .map((room) => room.getRoomInfo());
  }

  watchPlayer(
    roomId: number,
    visitorPlayerId: PlayerId | null,
    watchingPlayerId: PlayerId,
  ) {
    const room = this.#requireRoom(roomId);
    const players = room.getPlayers();
    const targetPlayer = players.find(
      (player) => player.playerInfo.id === watchingPlayerId,
    );
    if (!targetPlayer) {
      throw httpError(404, `Player ${watchingPlayerId} not in room`);
    }
    if (!room.config.watchable && visitorPlayerId !== watchingPlayerId) {
      throw httpError(401, `Room ${roomId} cannot be watched by other`);
    }
    if (
      players.some((player) => player.playerInfo.id === visitorPlayerId) &&
      visitorPlayerId !== watchingPlayerId
    ) {
      throw httpError(
        401,
        `You cannot watch ${watchingPlayerId}, he is your opponent!`,
      );
    }
    return {
      subscribe: (
        onEvent: (event: SSEPayload) => void,
        onComplete: () => void,
      ) => targetPlayer.subscribe(onEvent, onComplete),
      onDisconnect: () => {
        if (
          visitorPlayerId === watchingPlayerId &&
          room.status !== RoomStatus.Finished
        ) {
          console.warn(
            `Player ${visitorPlayerId} disconnected from room ${roomId} while game not finished (status=${room.status})`,
          );
        }
      },
    };
  }

  receivePlayerResponse(
    roomId: number,
    playerId: PlayerId,
    id: number,
    encodedResponse: string,
  ) {
    const room = this.#requireRoom(roomId);
    const player = room
      .getPlayers()
      .find((entry) => entry.playerInfo.id === playerId);
    if (!player) {
      throw httpError(404, `Player ${playerId} not in room`);
    }
    player.receiveResponse(id, encodedResponse);
  }

  receivePlayerGiveUp(roomId: number, playerId: PlayerId) {
    this.#requireRoom(roomId).giveUp(playerId);
  }

  #requireRoom(roomId: number, message = "Room not found"): Room {
    const room = this.#rooms.get(roomId);
    if (!room) {
      throw httpError(404, message);
    }
    return room;
  }
}

async function assertDeckValidForProfile(deck: Deck, profile: CompiledProfile) {
  try {
    await verifyDeckForProfile(deck, profile);
  } catch (error) {
    if (error instanceof DeckVerificationError) {
      throw httpError(400, `Deck verification failed: ${error.message}`);
    }
    throw error;
  }
}

function toShuffled<T>(array: readonly T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i]!, result[j]!] = [result[j]!, result[i]!];
  }
  return result;
}

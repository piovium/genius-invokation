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
import type Redis from "ioredis";
import type { RoomId } from "./ids.ts";
import type { RoomConfig } from "./rooms/types.ts";

const ACTIVE_ROOMS_KEY = "meta:active_rooms";
const DEPLOYING_KEY = "meta:deploying";
const KEY_TTL_SECONDS = 60 * 60;

export type HealthzProbeResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly activeRooms: number };

export interface DeployCoordinator {
  isDeploying(): Promise<boolean>;
  trackActiveRoom(roomId: RoomId, config: RoomConfig): Promise<void>;
  untrackActiveRoom(roomId: RoomId): Promise<void>;
  probeHealthz(): Promise<HealthzProbeResult>;
}

export function createDeployCoordinator(
  redis: Redis | null,
): DeployCoordinator {
  if (!redis) {
    return {
      isDeploying: async () => false,
      trackActiveRoom: async () => {},
      untrackActiveRoom: async () => {},
      probeHealthz: async () => ({ ok: true }),
    };
  }

  return {
    async isDeploying() {
      try {
        return (await redis.get(DEPLOYING_KEY)) !== null;
      } catch (error) {
        console.warn(`Failed to read ${DEPLOYING_KEY}: ${error}`);
        return false;
      }
    },

    async trackActiveRoom(roomId, config) {
      const id = String(roomId);
      try {
        const results = await redis
          .multi()
          .hset(ACTIVE_ROOMS_KEY, id, JSON.stringify(config))
          .hexpire(ACTIVE_ROOMS_KEY, KEY_TTL_SECONDS, "FIELDS", 1, id)
          .exec();
        if (results === null || results.some(([error]) => error !== null)) {
          console.warn(
            `Partial or aborted Redis MULTI/EXEC updating ${ACTIVE_ROOMS_KEY} for room ${roomId}`,
          );
        }
      } catch (error) {
        console.warn(
          `Failed to update ${ACTIVE_ROOMS_KEY} for room ${roomId}: ${error}`,
        );
      }
    },

    async untrackActiveRoom(roomId) {
      try {
        await redis.hdel(ACTIVE_ROOMS_KEY, String(roomId));
      } catch (error) {
        console.warn(
          `Failed to remove ${ACTIVE_ROOMS_KEY} entry for room ${roomId}: ${error}`,
        );
      }
    },

    async probeHealthz() {
      try {
        const activeRooms = await redis.hlen(ACTIVE_ROOMS_KEY);
        if (activeRooms > 0) {
          await redis.set(DEPLOYING_KEY, Date.now(), "EX", KEY_TTL_SECONDS);
          return { ok: false, activeRooms };
        }
        await redis.del(DEPLOYING_KEY);
        return { ok: true };
      } catch (error) {
        console.warn(`Failed to probe Redis healthz: ${error}`);
        return { ok: true };
      }
    },
  };
}

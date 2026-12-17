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
import Redis from "ioredis";

const ACTIVE_ROOMS_KEY = "meta:active_rooms";
const DEPLOYING_KEY = "meta:deploying";
const METADATA_TTL_SECONDS = 60 * 60;

export interface HealthzStatus {
  readonly redis: boolean;
  readonly healthzHost?: string;
  readonly matched: boolean;
  readonly activeRoomIds: string[];
}

export interface DeployCoordinator extends AsyncDisposable {
  isDeploying(): Promise<boolean>;
  markRoomActive(roomId: number, config: unknown): Promise<void>;
  markRoomInactive(roomId: number): Promise<void>;
  /**
   * 仅当部署探测请求命中 HEALTHZ_HOST 时检查活跃房间数；
   * 返回诊断信息及仍在进行中的房间列表（空数组表示可安全部署）。
   */
  checkHealthz(host: string | undefined): Promise<HealthzStatus>;
}

const NOOP_COORDINATOR: DeployCoordinator = {
  isDeploying: async () => false,
  markRoomActive: async () => {},
  markRoomInactive: async () => {},
  checkHealthz: async () => ({
    redis: false,
    matched: false,
    activeRoomIds: [],
  }),
  [Symbol.asyncDispose]: async () => {},
};

export function createDeployCoordinator(
  redisUrl?: string,
  healthzHost?: string,
): DeployCoordinator {
  if (!redisUrl) {
    return NOOP_COORDINATOR;
  }
  const redis = new Redis(redisUrl);
  return {
    async isDeploying() {
      return (await redis.get(DEPLOYING_KEY)) !== null;
    },
    async markRoomActive(roomId, config) {
      try {
        await redis.hset(
          ACTIVE_ROOMS_KEY,
          String(roomId),
          JSON.stringify(config),
        );
        await redis.hexpire(
          ACTIVE_ROOMS_KEY,
          METADATA_TTL_SECONDS,
          "FIELDS",
          1,
          String(roomId),
        );
      } catch (error) {
        console.warn(
          `Failed to update ${ACTIVE_ROOMS_KEY} for room ${roomId}: ${error}`,
        );
      }
    },
    async markRoomInactive(roomId) {
      await redis.hdel(ACTIVE_ROOMS_KEY, String(roomId));
    },
    async checkHealthz(host) {
      if (host !== healthzHost) {
        return {
          redis: true,
          healthzHost,
          matched: false,
          activeRoomIds: [],
        };
      }
      const activeRoomIds = await redis.hkeys(ACTIVE_ROOMS_KEY);
      if (activeRoomIds.length > 0) {
        await redis.set(DEPLOYING_KEY, Date.now(), "EX", METADATA_TTL_SECONDS);
        return {
          redis: true,
          healthzHost,
          matched: true,
          activeRoomIds,
        };
      }
      await redis.del(DEPLOYING_KEY);
      return {
        redis: true,
        healthzHost,
        matched: true,
        activeRoomIds: [],
      };
    },
    async [Symbol.asyncDispose]() {
      await redis.quit();
    },
  };
}

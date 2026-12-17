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
import crypto from "node:crypto";
import Redis from "ioredis";

const ACTIVE_ROOMS_KEY = "meta:active_rooms";
const DEPLOYING_KEY = "meta:deploying";
const METADATA_TTL_SECONDS = 60 * 60;
const NOOP_INSTANCE_ID = crypto.randomUUID();

export interface HealthzStatus {
  readonly instanceId: string;
  readonly redis: boolean;
  readonly healthzHost?: string;
  readonly matched: boolean;
  readonly ownActiveRoomIds: string[];
  readonly otherActiveRoomIds: string[];
  readonly deployAction: "none" | "set" | "cleared";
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
    instanceId: NOOP_INSTANCE_ID,
    redis: false,
    matched: false,
    ownActiveRoomIds: [],
    otherActiveRoomIds: [],
    deployAction: "none",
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
  const instanceId = crypto.randomUUID();
  const roomField = (roomId: number) => `${instanceId}:${roomId}`;
  const redis = new Redis(redisUrl);
  return {
    async isDeploying() {
      return (await redis.get(DEPLOYING_KEY)) !== null;
    },
    async markRoomActive(roomId, config) {
      const field = roomField(roomId);
      try {
        await redis.hset(ACTIVE_ROOMS_KEY, field, JSON.stringify(config));
        await redis.hexpire(
          ACTIVE_ROOMS_KEY,
          METADATA_TTL_SECONDS,
          "FIELDS",
          1,
          field,
        );
      } catch (error) {
        console.warn(
          `Failed to update ${ACTIVE_ROOMS_KEY} for room ${roomId}: ${error}`,
        );
      }
    },
    async markRoomInactive(roomId) {
      await redis.hdel(ACTIVE_ROOMS_KEY, roomField(roomId));
    },
    async checkHealthz(host) {
      if (host !== healthzHost) {
        return {
          instanceId,
          redis: true,
          healthzHost,
          matched: false,
          ownActiveRoomIds: [],
          otherActiveRoomIds: [],
          deployAction: "none",
        };
      }
      const activeRoomKeys = await redis.hkeys(ACTIVE_ROOMS_KEY);
      const ownPrefix = `${instanceId}:`;
      const ownActiveRoomIds = activeRoomKeys.filter((key) =>
        key.startsWith(ownPrefix),
      );
      // 忽略本进程自己的活跃房间：平台上线后的持续存活探测命中本容器时返回 200，
      // 且在排水期间不会误删新容器写入的部署锁。
      const otherActiveRoomIds = activeRoomKeys.filter(
        (key) => !key.startsWith(ownPrefix),
      );
      if (otherActiveRoomIds.length > 0) {
        await redis.set(DEPLOYING_KEY, Date.now(), "EX", METADATA_TTL_SECONDS);
        return {
          instanceId,
          redis: true,
          healthzHost,
          matched: true,
          ownActiveRoomIds,
          otherActiveRoomIds,
          deployAction: "set",
        };
      }
      if (activeRoomKeys.length === 0) {
        await redis.del(DEPLOYING_KEY);
        return {
          instanceId,
          redis: true,
          healthzHost,
          matched: true,
          ownActiveRoomIds,
          otherActiveRoomIds,
          deployAction: "cleared",
        };
      }
      return {
        instanceId,
        redis: true,
        healthzHost,
        matched: true,
        ownActiveRoomIds,
        otherActiveRoomIds,
        deployAction: "none",
      };
    },
    async [Symbol.asyncDispose]() {
      await redis.quit();
    },
  };
}

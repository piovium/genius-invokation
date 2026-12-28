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

import { randomUUID } from "node:crypto";
import Redis from "ioredis";
import { ServiceUnavailableException } from "../errors.ts";

export class DeploymentService implements AsyncDisposable {
  private readonly instanceId = randomUUID();

  private readonly redis: Redis | null;

  private constructor(redis: Redis | null) {
    this.redis = redis;
  }

  static async create() {
    const redisUrl = process.env.REDIS_URL;
    return new DeploymentService(redisUrl ? new Redis(redisUrl) : null);
  }

  async [Symbol.asyncDispose]() {
    await this.redis?.quit();
  }

  async checkHealth() {
    if (!this.redis) {
      return;
    }
    const activeRoomKeys = await this.redis.hkeys("meta:active_rooms");
    // Liveness probes must ignore this replica's rooms and preserve an active drain lock.
    const otherActiveRoomsCount = activeRoomKeys.filter(
      (key) => !key.startsWith(`${this.instanceId}:`),
    ).length;
    if (otherActiveRoomsCount > 0) {
      await this.redis.set("meta:deploying", Date.now(), "EX", 60 * 60);
      throw new ServiceUnavailableException(
        `There are still ${otherActiveRoomsCount} active rooms.`,
      );
    }
    if (activeRoomKeys.length === 0) {
      await this.redis.del("meta:deploying");
    }
  }

  async isDeploying() {
    return (
      this.redis !== null && (await this.redis.get("meta:deploying")) !== null
    );
  }

  async trackRoom(roomId: number, config: object) {
    if (!this.redis) {
      return;
    }
    const key = `${this.instanceId}:${roomId}`;
    await this.redis.hset("meta:active_rooms", key, JSON.stringify(config));
    await this.redis.hexpire("meta:active_rooms", 60 * 60, "FIELDS", 1, key);
  }

  async untrackRoom(roomId: number) {
    await this.redis?.hdel("meta:active_rooms", `${this.instanceId}:${roomId}`);
  }
}

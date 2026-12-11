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
import { DEFAULT_ASSETS_MANAGER } from "@gi-tcg/assets-manager";
import { setAsyncContext } from "@gi-tcg/core";
import Redis from "ioredis";
import { createDeployCoordinator } from "./infra/coordination.ts";
import { connectDatabase } from "./infra/db/client.ts";
import { createDecksService } from "./domains/decks/index.ts";
import { loadEnv, type ServerEnv } from "./infra/env.ts";
import { createGamesService } from "./domains/games.ts";
import { createGitHubClient } from "./infra/github.ts";
import { ProfileRegistry } from "./domains/profiles/index.ts";
import { createRoomArchiver } from "./domains/rooms/archive.ts";
import { RoomManager } from "./domains/rooms/manager.ts";
import { TaskScope } from "./infra/tasks.ts";
import { createUsersService } from "./domains/users.ts";

export async function createRuntime(env: ServerEnv = loadEnv()) {
  await using stack = new AsyncDisposableStack();

  await setAsyncContext(true);

  const [, dbHandle, profiles] = await Promise.all([
    DEFAULT_ASSETS_MANAGER.prepareForSync(),
    connectDatabase(env).then((handle) => stack.use(handle)),
    ProfileRegistry.load(),
  ]);
  const redis = env.redisUrl
    ? new Redis(env.redisUrl, {
        commandTimeout: 2_000,
        // Fail fast when disconnected so deploy probes degrade cleanly instead of queuing forever.
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
      })
    : null;
  if (redis) {
    // Attach an error listener so idle Redis disconnects never trigger uncaughtException.
    redis.on("error", (error) => {
      console.error("Redis client error:", error);
    });
    stack.defer(async () => {
      await redis.quit().catch(() => {
        redis.disconnect();
      });
    });
  }

  const tasks = stack.use(new TaskScope());
  const coordinator = createDeployCoordinator(redis);
  const github = createGitHubClient(env.github);

  const users = createUsersService({
    db: dbHandle.db,
    github,
    allowDevTokens: !env.isProduction,
  });
  const decks = createDecksService({ db: dbHandle.db, profiles });
  const games = createGamesService({ db: dbHandle.db });

  const archiver = createRoomArchiver({
    env,
    games,
    tasks,
  });

  const rooms = new RoomManager({
    profiles,
    users,
    decks,
    coordinator,
    archiver,
    tasks,
    jwtSecret: env.jwtSecret,
    drainOnShutdown: env.isProduction,
  });

  return {
    env,
    db: dbHandle.db,
    tasks,
    coordinator,
    github,
    profiles,
    users,
    decks,
    games,
    rooms,
    disposeStack: stack.move(),
  };
}

export type ServerRuntime = Awaited<ReturnType<typeof createRuntime>>;

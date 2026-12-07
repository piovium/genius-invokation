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

import { DEFAULT_ASSETS_MANAGER } from "@gi-tcg/assets-manager";
import { setAsyncContext } from "@gi-tcg/core";
import Redis from "ioredis";
import { createAuthMiddleware } from "./auth";
import { connectDatabase } from "./db/client";
import { createDecksModule } from "./decks";
import { loadEnv, type ServerEnv } from "./env";
import { createFrontendApp } from "./frontend";
import { createGamesModule } from "./games";
import { createGitHubClient } from "./github";
import { MetricsCollector } from "./metrics";
import { ProfileRegistry } from "./profiles";
import { createRoomArchiver } from "./rooms/archive";
import { RoomManager } from "./rooms/manager";
import { createUsersModule } from "./users";

export async function createRuntime(env: ServerEnv = loadEnv()) {
  await using stack = new AsyncDisposableStack();

  await setAsyncContext(true);
  DEFAULT_ASSETS_MANAGER.prepareForSync();

  const dbHandle = stack.use(await connectDatabase(env));
  const redis = env.redisUrl ? new Redis(env.redisUrl) : null;
  if (redis) {
    stack.defer(async () => {
      await redis.quit();
    });
  }

  const [profiles, frontendApp] = await Promise.all([
    ProfileRegistry.load(),
    createFrontendApp(env.isProduction),
  ]);

  const metrics = new MetricsCollector();
  const github = createGitHubClient(env.github);
  const auth = createAuthMiddleware(env.jwtSecret);
  const users = createUsersModule({ db: dbHandle.db, github, auth });
  const decks = createDecksModule({ db: dbHandle.db, profiles, auth });
  const games = createGamesModule({ db: dbHandle.db, metrics, auth });

  const archiver = createRoomArchiver({
    s3: env.s3,
    debugLogReceiveUrl: env.debugLogReceiveUrl,
    addGame: games.addGame,
  });

  const rooms = new RoomManager({
    profiles,
    users,
    decks,
    metrics,
    redis,
    archiver,
    jwtSecret: env.jwtSecret,
  });

  return {
    env,
    db: dbHandle.db,
    redis,
    github,
    profiles,
    metrics,
    auth,
    users,
    decks,
    games,
    rooms,
    frontendApp,
    disposeStack: stack.move(),
  };
}

export type ServerRuntime = Awaited<ReturnType<typeof createRuntime>>;

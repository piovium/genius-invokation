// Copyright (C) 2024-2025 Guyutongxue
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

import { AssetsManager } from "@gi-tcg/assets-manager";
import { IS_BETA } from "@gi-tcg/config";
import { AuthService } from "./auth";
import { DbService } from "./db";
import { DecksService } from "./decks";
import { DeploymentService } from "./deployment";
import { GamesService } from "./games";
import { MetricsService } from "./metrics";
import { ProfilesService } from "./profiles";
import { RoomsService } from "./rooms";
import { S3Service } from "./s3";
import { UsersService } from "./users";

export type Services = Awaited<ReturnType<typeof createServices>>;

export async function createServices(stack: AsyncDisposableStack) {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error("JWT_SECRET environment variable is not set.");
  }
  const githubUserUrl =
    process.env.GH_GET_USER_API_URL || "https://api.github.com/user";
  const profiles = await register(ProfilesService, {
    presets: IS_BETA ? [] : (await import("../profiles/builtin")).presets,
  });
  const db = await register(DbService, {
    url: process.env.DATABASE_URL,
    connectionLimit: Number(process.env.DATABASE_CONNECTION_LIMIT),
    dataDir: process.env.PGLITE_DATA_DIR,
  });
  const deployment = await register(DeploymentService, {
    redisUrl: process.env.REDIS_URL,
  });
  const metrics = await register(MetricsService, { prefix: "gi_node_" });
  const users = await register(UsersService, { db, githubUserUrl });
  const auth = await register(AuthService, { users, jwtSecret, githubUserUrl });
  const decks = await register(DecksService, {
    db,
    profiles,
    assets: new AssetsManager({ officialDeckCompatible: true }),
  });
  const games = await register(GamesService, { db, metrics });
  const s3 = await register(S3Service);
  const rooms = await register(RoomsService, {
    profiles,
    users,
    decks,
    games,
    metrics,
    deployment,
    s3,
  });
  return {
    profiles,
    db,
    deployment,
    metrics,
    users,
    auth,
    decks,
    games,
    s3,
    rooms,
  };

  async function register<
    Args extends unknown[],
    Instance extends AsyncDisposable,
  >(
    ctor: { create(...args: Args): Promise<Instance> },
    ...args: NoInfer<Args>
  ): Promise<Instance> {
    return stack.use(await ctor.create(...args));
  }
}

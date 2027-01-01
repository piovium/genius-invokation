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

import { AuthService } from "./auth.ts";
import { BotsService } from "./bots.ts";
import { DbService } from "./db.ts";
import { DecksService } from "./decks.ts";
import { DeploymentService } from "./deployment.ts";
import { GamesService } from "./games.ts";
import { MetricsService } from "./metrics.ts";
import { ProfilesService } from "./profiles.ts";
import { RoomsService } from "./rooms.ts";
import { S3Service } from "./s3.ts";
import { UsersService } from "./users.ts";

export type Services = Awaited<ReturnType<typeof createServices>>;

export async function createServices(stack: AsyncDisposableStack) {
  const profiles = await register(ProfilesService);
  const db = await register(DbService);
  const metrics = await register(MetricsService);
  const users = await register(UsersService, { db });
  const auth = await register(AuthService, { users });
  const decks = await register(DecksService, { db, profiles });
  const bots = await register(BotsService, { db, profiles, decks });
  const games = await register(GamesService, { db, metrics });
  const s3 = await register(S3Service);
  const deployment = await register(DeploymentService);
  const rooms = await register(RoomsService, {
    bots,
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
    bots,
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

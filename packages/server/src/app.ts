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

import { WEB_CLIENT_BASE_PATH } from "@gi-tcg/config";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { except } from "hono/combine";
import { cors } from "hono/cors";
import { createAuthRoutes } from "./auth.ts";
import { createDecksRoutes } from "./decks/routes.ts";
import { handleError, httpError } from "./errors.ts";
import { createFrontendApp } from "./frontend.ts";
import { createGamesRoutes } from "./games.ts";
import { createMetricsRoutes } from "./metrics.ts";
import { createProfilesRoutes } from "./profiles/registry.ts";
import { createRoomsRoutes } from "./rooms/routes.ts";
import type { ServerRuntime } from "./runtime.ts";
import { createSystemRoutes } from "./system.ts";
import { createUsersRoutes } from "./users.ts";

export async function createApp(runtime: ServerRuntime) {
  const { config, db, deploy, profiles, metrics, auth, rooms } = runtime;
  const api = new Hono()
    .route("/", createSystemRoutes({ config, deploy }))
    .route("/auth", createAuthRoutes({ db, config, auth }))
    .route(
      "/users",
      createUsersRoutes({
        db,
        getUserApiUrl: config.github.getUserApiUrl,
        auth,
      }),
    )
    .route("/profiles", createProfilesRoutes(profiles))
    .route("/games", createGamesRoutes({ db, auth }))
    .route("/decks", createDecksRoutes({ db, auth, profiles }))
    .route(
      "/rooms",
      createRoomsRoutes({
        db,
        getUserApiUrl: config.github.getUserApiUrl,
        auth,
        rooms,
      }),
    )
    .all("*", () => {
      throw httpError(404);
    });

  return new Hono()
    .onError(handleError)
    .use(bodyLimit({ maxSize: 1024 * 1024 }))
    .use(
      except(
        () => config.isProduction,
        cors({
          origin: "*",
          allowMethods: ["HEAD", "GET", "POST", "PUT", "PATCH", "DELETE"],
        }),
      ),
    )
    .route(`${WEB_CLIENT_BASE_PATH}api`, api)
    .route("/", createMetricsRoutes(metrics))
    .route("/", await createFrontendApp(config.isProduction));
}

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

import { Hono } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { WEB_CLIENT_BASE_PATH } from "@gi-tcg/config";
import { createAppRoutes } from "./app";
import { createAuthRoutes } from "./auth";
import { createUsersRoutes } from "./users";
import { createGamesRoutes } from "./games";
import { createDecksRoutes } from "./decks";
import { createProfilesRoutes } from "./profiles";
import { createRoomsRoutes } from "./rooms";
import { createMetricsRoutes } from "./metrics";
import { createSession } from "./session";
import type { Services } from "../services/index";
import { handleError, NotFoundException } from "../errors";
import { frontendApp } from "./frontend";
import { except } from "hono/combine";

export function createApp(services: Services) {
  const session = createSession(services.auth.jwtSecret);
  const api = new Hono()
    .route("/", createAppRoutes(services))
    .route("/auth", createAuthRoutes(services))
    .route("/users", createUsersRoutes(services, session))
    .route("/profiles", createProfilesRoutes(services))
    .route("/games", createGamesRoutes(services, session))
    .route("/decks", createDecksRoutes(services, session))
    .route("/rooms", createRoomsRoutes(services, session))
    .all("*", () => {
      throw new NotFoundException();
    });

  return new Hono()
    .onError(handleError)
    .use(bodyLimit({ maxSize: 1024 * 1024 }))
    .use(
      except(
        () => process.env.NODE_ENV === "production",
        cors({
          origin: "*",
          allowMethods: ["HEAD", "GET", "POST", "PUT", "PATCH", "DELETE"],
        }),
      ),
    )
    .route(`${WEB_CLIENT_BASE_PATH}api`, api)
    .route("/", createMetricsRoutes(services))
    .route("/", frontendApp);
}

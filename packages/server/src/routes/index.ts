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

import { Hono } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { except } from "hono/combine";
import { WEB_CLIENT_BASE_PATH } from "@gi-tcg/config";
import { appRoutes } from "./app";
import { authRoutes } from "./auth";
import { usersRoutes } from "./users";
import { gamesRoutes } from "./games";
import { decksRoutes } from "./decks";
import { profilesRoutes } from "./profiles";
import { roomsRoutes } from "./rooms";
import { metricsRoutes } from "./metrics";
import type { Services } from "../services/index";
import { handleError, NotFoundException } from "../errors";
import { frontendApp } from "./frontend";

const api = new Hono()
  .route("/", appRoutes)
  .route("/auth", authRoutes)
  .route("/users", usersRoutes)
  .route("/profiles", profilesRoutes)
  .route("/games", gamesRoutes)
  .route("/decks", decksRoutes)
  .route("/rooms", roomsRoutes)
  .all("*", () => {
    throw new NotFoundException();
  });

export function createApp(services: Services) {
  const keys = Object.keys(services) as (keyof Services)[];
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
    .use(async (c, next) => {
      for (const key of keys) {
        c.set(key, services[key]);
      }
      await next();
    })
    .route(`${WEB_CLIENT_BASE_PATH}api`, api)
    .route("/", metricsRoutes)
    .route("/", frontendApp);
}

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
import { appRoutes } from "./app.ts";
import { authRoutes } from "./auth.ts";
import { botsRoutes } from "./bots.ts";
import { usersRoutes } from "./users.ts";
import { gamesRoutes } from "./games.ts";
import { decksRoutes } from "./decks.ts";
import { profilesRoutes } from "./profiles.ts";
import { roomsRoutes } from "./rooms.ts";
import { metricsRoutes } from "./metrics.ts";
import type { Services } from "../services/index.ts";
import { handleError, NotFoundException } from "../errors.ts";
import { frontendApp } from "./frontend.ts";

const api = new Hono()
  .route("/", appRoutes)
  .route("/auth", authRoutes)
  .route("/users", usersRoutes)
  .route("/bots", botsRoutes)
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
    .route(`/api`, api)
    // 这玩意儿能不能删了 @xqm32
    .route("/", metricsRoutes)
    .route("/", frontendApp);
}

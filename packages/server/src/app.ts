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
import { CORE_VERSION, CURRENT_VERSION, VERSIONS } from "@gi-tcg/core";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { except } from "hono/combine";
import { cors } from "hono/cors";
import simpleGit, { type LogResult } from "simple-git";
import { createAuthRoutes } from "./auth";
import type { RailwayMetadata } from "./env";
import { AppError, type AppEnv, handleError } from "./http";
import { createMetricsRoutes } from "./metrics";
import { createProfilesRoutes } from "./profiles";
import { createRoomsRoutes } from "./rooms/routes";
import type { ServerRuntime } from "./runtime";

function fallbackGitLog(railway: RailwayMetadata | null): LogResult {
  const latestLog: LogResult["latest"] = railway
    ? {
        message: railway.commitMessage,
        hash: railway.commitSha,
        author_email: `${railway.serviceName}@${railway.publicDomain}`,
        author_name: railway.author,
        body: "",
        date: new Date().toISOString(),
        refs: `HEAD -> ${railway.branch}, origin/${railway.branch}`,
      }
    : {
        message: "",
        hash: "unknown",
        author_email: "unknown@.local",
        author_name: "unknown",
        body: "",
        date: new Date().toISOString(),
        refs: "",
      };
  return {
    latest: latestLog,
    all: [latestLog],
    total: 1,
  };
}

export function createApp(runtime: ServerRuntime) {
  const { env, redis, github, profiles, metrics, auth, users, decks, games, rooms } =
    runtime;

  let cachedGitRevision: Promise<LogResult["latest"]> | undefined;
  const getGitRevision = () => {
    cachedGitRevision ??= simpleGit()
      .log({ maxCount: 1 })
      .catch(() => fallbackGitLog(env.railway))
      .then((result) => result.latest);
    return cachedGitRevision;
  };

  const api = new Hono<AppEnv>()
    .use(auth.resolveAuth)
    .get("/version", async (c) =>
      c.json({
        revision: await getGitRevision(),
        supportedGameVersions: VERSIONS,
        currentGameVersion: CURRENT_VERSION,
        coreVersion: CORE_VERSION,
      }),
    )
    .get("/data_code_analyzer_result", async (c) => {
      const { analyzeResult } = await import("@gi-tcg/data-code-analyzer");
      c.header("Access-Control-Allow-Origin", "*");
      return c.json(analyzeResult);
    })
    .get("/teapot", () => {
      throw new AppError(418, "I'm a teapot~");
    })
    .get("/hello", (c) => c.text("Hello World!"))
    .get("/healthz", async (c) => {
      if (
        redis &&
        env.healthzHost &&
        c.req.header("host") === env.healthzHost
      ) {
        const activeRoomsCount = await redis.hlen("meta:active_rooms");
        if (activeRoomsCount) {
          await redis.set("meta:deploying", Date.now());
          await redis.expire("meta:deploying", 60 * 60);
          throw new AppError(
            503,
            `There are still ${activeRoomsCount} active rooms.`,
          );
        }
        await redis.del("meta:deploying");
      }
      return c.body(null, 200);
    })
    .route(
      "/auth",
      createAuthRoutes({ env, github, upsertUser: users.upsertUser }),
    )
    .route("/users", users.routes)
    .route("/profiles", createProfilesRoutes(profiles))
    .route("/games", games.routes)
    .route("/decks", decks.routes)
    .route("/rooms", createRoomsRoutes({ rooms, auth }))
    .all("*", () => {
      throw new AppError(404);
    });

  return new Hono()
    .onError(handleError)
    .use(bodyLimit({ maxSize: 1024 * 1024 }))
    .use(
      except(
        () => env.isProduction,
        cors({
          origin: "*",
          allowMethods: ["HEAD", "GET", "POST", "PUT", "PATCH", "DELETE"],
        }),
      ),
    )
    .route(`${WEB_CLIENT_BASE_PATH}api`, api)
    .route("/", createMetricsRoutes(metrics))
    .route("/", runtime.frontendApp);
}

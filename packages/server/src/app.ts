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

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { WEB_CLIENT_BASE_PATH } from "@gi-tcg/config";
import { CORE_VERSION, CURRENT_VERSION, VERSIONS } from "@gi-tcg/core";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { except } from "hono/combine";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";
import { methodNotAllowed } from "hono/method-not-allowed";
import { timeout } from "hono/timeout";
import { createAuthMiddleware, createAuthRoutes } from "./domains/auth.ts";
import { createDecksRoutes } from "./domains/decks/index.ts";
import type { RailwayMetadata } from "./infra/env.ts";
import { DomainError } from "./infra/errors.ts";
import { createGamesRoutes } from "./domains/games.ts";
import { apiFactory, handleError } from "./infra/http.ts";
import { createProfilesRoutes } from "./domains/profiles/index.ts";
import { createRoomsRoutes } from "./domains/rooms/routes.ts";
import type { ServerRuntime } from "./runtime.ts";
import { createUsersRoutes } from "./domains/users.ts";

const execFileAsync = promisify(execFile);

interface GitRevision {
  hash: string;
  message: string;
  author_email: string;
  author_name: string;
  body: string;
  date: string;
  refs: string;
}

function fallbackGitRevision(railway: RailwayMetadata | null): GitRevision {
  if (railway) {
    return {
      message: railway.commitMessage,
      hash: railway.commitSha,
      author_email: `${railway.serviceName}@${railway.publicDomain}`,
      author_name: railway.author,
      body: "",
      date: new Date().toISOString(),
      refs: `HEAD -> ${railway.branch}, origin/${railway.branch}`,
    };
  }
  return {
    message: "",
    hash: "unknown",
    author_email: "unknown@.local",
    author_name: "unknown",
    body: "",
    date: new Date().toISOString(),
    refs: "",
  };
}

async function readGitRevision(
  railway: RailwayMetadata | null,
): Promise<GitRevision> {
  const { stdout } = await execFileAsync("git", [
    "log",
    "-1",
    "--format=%H%x00%s%x00%ae%x00%an%x00%b%x00%aI%x00%D",
  ]);
  const [
    hash = "",
    message = "",
    author_email = "",
    author_name = "",
    body = "",
    date = "",
    refs = "",
  ] = stdout.split("\0");
  if (!hash) {
    return fallbackGitRevision(railway);
  }
  return {
    hash: hash.trim(),
    message: message.trim(),
    author_email: author_email.trim(),
    author_name: author_name.trim(),
    body: body.trim(),
    date: date.trim(),
    refs: refs.trim(),
  };
}

export function createApiApp(runtime: ServerRuntime) {
  const {
    env,
    coordinator,
    github,
    profiles,
    users,
    decks,
    games,
    rooms,
  } = runtime;

  const auth = createAuthMiddleware(env.jwtSecret);
  let cachedGitRevision: Promise<GitRevision> | undefined;
  let cachedAnalyzerJson: Promise<string> | undefined;
  const getGitRevision = () => {
    cachedGitRevision ??= readGitRevision(env.railway).catch(() =>
      fallbackGitRevision(env.railway),
    );
    return cachedGitRevision;
  };
  const getAnalyzerJson = () => {
    cachedAnalyzerJson ??= import("@gi-tcg/data-code-analyzer").then(
      ({ analyzeResult }) => JSON.stringify(analyzeResult),
    );
    return cachedAnalyzerJson;
  };

  const api = apiFactory.createApp();
  const routes = api
    .onError(handleError)
    .use(
      methodNotAllowed({
        app: api,
        onMethodNotAllowed: (c, methods) =>
          c.json({ error: "Method Not Allowed" }, 405, {
            Allow: methods.join(", "),
          }),
      }),
    )
    .use(
      // Exclude long-lived SSE streams from the 30s request timeout.
      except((c) => c.req.path.endsWith("/notification"), timeout(30_000)),
    )
    .use(auth.resolveAuth)
    .get(
      "/version",
      apiFactory.defineHandler(async () => ({
        revision: await getGitRevision(),
        supportedGameVersions: VERSIONS,
        currentGameVersion: CURRENT_VERSION,
        coreVersion: CORE_VERSION,
      })),
    )
    .get("/data_code_analyzer_result", async (c) => {
      c.header("Access-Control-Allow-Origin", "*");
      c.header("Content-Type", "application/json; charset=UTF-8");
      return c.body(await getAnalyzerJson());
    })
    .get("/teapot", () => {
      throw new HTTPException(418, { message: "I'm a teapot~" });
    })
    .get("/hello", (c) => c.text("Hello World!"))
    .get("/healthz", async (c) => {
      if (env.healthzHost && c.req.header("host") === env.healthzHost) {
        const probe = await coordinator.probeHealthz();
        if (!probe.ok) {
          throw new DomainError(
            "service_unavailable",
            `There are still ${probe.activeRooms} active rooms.`,
          );
        }
      }
      return c.body(null, 200);
    })
    .route("/auth", createAuthRoutes({ env, github, users }))
    .route("/users", createUsersRoutes({ users, auth }))
    .route("/profiles", createProfilesRoutes(profiles))
    .route("/games", createGamesRoutes({ games, auth }))
    .route("/decks", createDecksRoutes({ decks, profiles, auth }))
    .route("/rooms", createRoomsRoutes({ rooms, auth }));

  // Return 404 directly (without setting c.error) so methodNotAllowed still upgrades 404 to 405
  // and unknown /api/* paths do not fall through to the frontend SPA fallback.
  routes.all("*", (c) => c.json({ error: "Not Found" }, 404));
  return routes;
}

export type ApiApp = ReturnType<typeof createApiApp>;

export function createApp(runtime: ServerRuntime, frontendApp: Hono) {
  const app = new Hono().onError(handleError);
  if (
    !runtime.env.isProduction &&
    !process.env.VITEST &&
    !process.env.NODE_TEST_CONTEXT
  ) {
    app.use(logger());
  }
  return app
    .use(bodyLimit({ maxSize: 1024 * 1024 }))
    .use(
      except(
        () => runtime.env.isProduction,
        cors({
          origin: "*",
          allowMethods: ["HEAD", "GET", "POST", "PUT", "PATCH", "DELETE"],
        }),
      ),
    )
    .route(`${WEB_CLIENT_BASE_PATH}api`, createApiApp(runtime))
    .route("/", frontendApp);
}

export type ServerApp = ReturnType<typeof createApp>;

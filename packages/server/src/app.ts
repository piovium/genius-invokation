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
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { DEFAULT_ASSETS_MANAGER } from "@gi-tcg/assets-manager";
import { IS_BETA, WEB_CLIENT_BASE_PATH } from "@gi-tcg/config";
import {
  CORE_VERSION,
  CURRENT_VERSION,
  setAsyncContext,
  VERSIONS,
} from "@gi-tcg/core";
import { serveStatic } from "@hono/node-server/serve-static";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { except } from "hono/combine";
import { compress } from "hono/compress";
import { cors } from "hono/cors";
import { etag } from "hono/etag";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";
import { methodNotAllowed } from "hono/method-not-allowed";
import { timeout } from "hono/timeout";
import {
  createAuthMiddleware,
  createAuthRoutes,
  createGitHubClient,
} from "./auth.ts";
import { connectDatabase } from "./db.ts";
import { createDecksRoutes, getDeck } from "./decks/index.ts";
import { loadEnv, type RailwayMetadata, type ServerEnv } from "./env.ts";
import { createGamesRoutes } from "./games.ts";
import { apiFactory, DomainError, handleError, TaskScope } from "./http.ts";
import { createProfilesRoutes, ProfileRegistry } from "./profiles/index.ts";
import { connectDeployCoordinator } from "./redis.ts";
import { createRoomArchiver } from "./rooms/archive.ts";
import { RoomManager } from "./rooms/manager.ts";
import { createRoomsRoutes } from "./rooms/routes.ts";
import { createUsersRoutes, createUsersService } from "./users.ts";

const execFileAsync = promisify(execFile);
const PUBLIC_DIR = path.resolve(import.meta.dirname, "../public");

export async function createRuntime(env: ServerEnv = loadEnv()) {
  await using stack = new AsyncDisposableStack();
  await setAsyncContext(true);

  const [, dbHandle, profiles] = await Promise.all([
    DEFAULT_ASSETS_MANAGER.prepareForSync(),
    connectDatabase(env).then((handle) => stack.use(handle)),
    ProfileRegistry.load(),
  ]);

  const coordinator = stack.use(connectDeployCoordinator(env.redisUrl));
  const tasks = stack.use(new TaskScope());
  const github = createGitHubClient(env.github);
  const users = createUsersService({
    db: dbHandle.db,
    github,
    allowDevTokens: !env.isProduction,
  });
  const archiver = createRoomArchiver({ env, db: dbHandle.db, tasks });
  const rooms = new RoomManager({
    profiles,
    users,
    getDeck: (userId, deckId) => getDeck(dbHandle.db, userId, deckId),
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
    rooms,
    disposeStack: stack.move(),
  };
}

export type ServerRuntime = Awaited<ReturnType<typeof createRuntime>>;

function fallbackGitRevision(railway: RailwayMetadata | null) {
  return railway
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
}

async function readGitRevision(railway: RailwayMetadata | null) {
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

export async function createFrontendApp(
  isProduction: boolean,
  publicDir = PUBLIC_DIR,
) {
  const app = new Hono();
  if (!isProduction) {
    return app;
  }

  const rawIndex = await readFile(
    path.join(publicDir, "index.html"),
    "utf8",
  ).catch((cause) => {
    throw new Error(
      `Cannot read frontend index.html in ${publicDir}; build server and its dependencies before starting production.`,
      { cause },
    );
  });

  const indexHtml = rawIndex
    .replace(
      "<!-- server:head -->",
      IS_BETA ? '<meta name="robots" content="noindex">' : "",
    )
    .replace("<!-- server:body -->", "");

  const serveIndex = (c: Context) => {
    c.header("Cache-Control", "public, no-cache, must-revalidate");
    return c.html(indexHtml);
  };

  app.use(`${WEB_CLIENT_BASE_PATH}*`, compress(), etag());
  app.use(`${WEB_CLIENT_BASE_PATH}assets/*`, async (c, next) => {
    await next();
    if (c.res.ok && !c.res.headers.has("Cache-Control")) {
      c.header("Cache-Control", "public, max-age=31536000, immutable");
    }
  });

  const baseNoSuffix = WEB_CLIENT_BASE_PATH.replace(/(.+)\/$/, "$1");
  if (baseNoSuffix !== WEB_CLIENT_BASE_PATH) {
    app.get(baseNoSuffix, serveIndex);
  }
  app.get(WEB_CLIENT_BASE_PATH, serveIndex);
  app.get(`${WEB_CLIENT_BASE_PATH}index.html`, serveIndex);
  app.use(
    `${WEB_CLIENT_BASE_PATH}*`,
    serveStatic({
      root: publicDir,
      rewriteRequestPath: (reqPath) =>
        reqPath.startsWith(WEB_CLIENT_BASE_PATH)
          ? reqPath.slice(WEB_CLIENT_BASE_PATH.length)
          : reqPath,
    }),
  );

  app.get(`${WEB_CLIENT_BASE_PATH}*`, serveIndex);
  return app;
}

export function createApiApp(runtime: ServerRuntime) {
  const { env, db, coordinator, github, profiles, users, rooms } = runtime;
  const auth = createAuthMiddleware(env.jwtSecret);
  let cachedGitRevision:
    | Promise<ReturnType<typeof fallbackGitRevision>>
    | undefined;
  let cachedAnalyzerJson: Promise<string> | undefined;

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
    .use(except((c) => c.req.path.endsWith("/notification"), timeout(30_000)))
    .use(auth.resolveAuth)
    .get(
      "/version",
      apiFactory.defineHandler(async () => ({
        revision: await (cachedGitRevision ??= readGitRevision(
          env.railway,
        ).catch(() => fallbackGitRevision(env.railway))),
        supportedGameVersions: VERSIONS,
        currentGameVersion: CURRENT_VERSION,
        coreVersion: CORE_VERSION,
      })),
    )
    .get("/data_code_analyzer_result", async (c) => {
      c.header("Access-Control-Allow-Origin", "*");
      c.header("Content-Type", "application/json; charset=UTF-8");
      return c.body(
        await (cachedAnalyzerJson ??= import("@gi-tcg/data-code-analyzer").then(
          ({ analyzeResult }) => JSON.stringify(analyzeResult),
        )),
      );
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
    .route("/games", createGamesRoutes({ db, auth }))
    .route("/decks", createDecksRoutes({ db, profiles, auth }))
    .route("/rooms", createRoomsRoutes({ rooms, auth }));

  // Return 404 directly so methodNotAllowed upgrades 404 to 405 without hitting SPA fallback.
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

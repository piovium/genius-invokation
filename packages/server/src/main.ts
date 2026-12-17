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

import console from "node:console";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { WEB_CLIENT_BASE_PATH } from "@gi-tcg/config";
import { setAsyncContext } from "@gi-tcg/core";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { except } from "hono/combine";
import { cors } from "hono/cors";
import { createAuth, createAuthRoutes, createUsersRoutes } from "./auth.ts";
import { createDatabase } from "./db/client.ts";
import { createDecksRoutes } from "./decks/routes.ts";
import { createGamesRoutes, recordGame } from "./games.ts";
import { handleError, httpError } from "./http.ts";
import { createGameArchive } from "./ops/archive.ts";
import { createDeployCoordinator } from "./ops/deploy.ts";
import { createFrontendApp } from "./ops/frontend.ts";
import { createSystemRoutes } from "./ops/system.ts";
import { createProfilesRoutes, ProfileRegistry } from "./profiles/registry.ts";
import { RoomManager } from "./rooms/manager.ts";
import { Room } from "./rooms/room.ts";
import { createRoomsRoutes } from "./rooms/routes.ts";

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const jwtSecret = env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error("JWT_SECRET environment variable is not set.");
  }
  const parsedLimit = Number(env.DATABASE_CONNECTION_LIMIT);

  return {
    isProduction: env.NODE_ENV === "production",
    port: Number(env.PORT ?? 3000),
    jwtSecret,
    database: {
      url: env.DATABASE_URL,
      connectionLimit:
        Number.isInteger(parsedLimit) && parsedLimit > 0
          ? parsedLimit
          : undefined,
      pgliteDataDir: env.PGLITE_DATA_DIR,
    },
    redisUrl: env.REDIS_URL,
    healthzHost: env.HEALTHZ_HOST,
    github: {
      clientId: env.GH_CLIENT_ID,
      clientSecret: env.GH_CLIENT_SECRET,
      codeExchangeUrl:
        env.GH_CODE_EXCHANGE_URL ||
        "https://github.com/login/oauth/access_token",
      getUserApiUrl: env.GH_GET_USER_API_URL || "https://api.github.com/user",
    },
    s3: env.S3_ENDPOINT
      ? {
          endpoint: env.S3_ENDPOINT,
          region: env.S3_REGION,
          accessKeyId: env.S3_ACCESS_KEY_ID ?? "",
          secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? "",
          bucket: env.S3_BUCKET ?? "",
          prefix: env.S3_PREFIX,
        }
      : null,
    debugLogReceiveUrl: env.DEBUG_LOG_RECEIVE_URL,
    railway: env.RAILWAY_SERVICE_NAME
      ? {
          serviceName: env.RAILWAY_SERVICE_NAME,
          publicDomain: env.RAILWAY_PUBLIC_DOMAIN,
          deploymentId: env.RAILWAY_DEPLOYMENT_ID,
          replicaId: env.RAILWAY_REPLICA_ID,
          gitCommitMessage: env.RAILWAY_GIT_COMMIT_MESSAGE,
          gitCommitSha: env.RAILWAY_GIT_COMMIT_SHA,
          gitAuthor: env.RAILWAY_GIT_AUTHOR,
          gitBranch: env.RAILWAY_GIT_BRANCH,
        }
      : null,
  };
}

export type ServerConfig = ReturnType<typeof loadConfig>;

export async function createServer(config: ServerConfig = loadConfig()) {
  await using disposeStack = new AsyncDisposableStack();

  await setAsyncContext(true);

  const { db } = disposeStack.use(
    await createDatabase({
      ...config.database,
      isProduction: config.isProduction,
    }),
  );
  const deploy = disposeStack.use(
    createDeployCoordinator(config.redisUrl, config.healthzHost),
  );
  const [profiles, frontendApp] = await Promise.all([
    ProfileRegistry.load(),
    createFrontendApp(config.isProduction),
  ]);
  const archive = createGameArchive(config.s3, config.debugLogReceiveUrl);
  const auth = createAuth(config.jwtSecret);

  const rooms = new RoomManager(profiles, {
    isDeploying: () => deploy.isDeploying(),
    onRoomStarted: (room) => deploy.markRoomActive(room.id, room.config),
    onRoomFinished: (room, result) => {
      const players = room.getPlayers();
      archive.uploadGameLog(room.id, result.serializedLog);
      if (players.some((player) => player.playerInfo.isGuest)) {
        return;
      }
      const playerIds = players.map(
        (player) => player.playerInfo.id,
      ) as number[];
      const winnerId =
        result.winner === null ? null : playerIds[result.winner]!;
      void recordGame(db, {
        coreVersion: Room.CORE_VERSION,
        gameVersion: room.compiledProfile.profile.id,
        profile: room.compiledProfile.profile,
        data: result.serializedLog,
        winnerId,
        playerIds,
      }).catch((error) => {
        console.error(`Failed to store room ${room.id} game: ${error}`);
      });
    },
    onRoomRemoved: (room) => deploy.markRoomInactive(room.id),
    onGameError: (payload) => archive.sendDebugLog("gameErrorLog", payload),
  });

  const api = new Hono()
    .route("/", createSystemRoutes({ railway: config.railway, deploy }))
    .route(
      "/auth",
      createAuthRoutes({
        db,
        github: config.github,
        isProduction: config.isProduction,
        auth,
      }),
    )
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

  const app = new Hono()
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
    .route("/", frontendApp);

  const ownedStack = disposeStack.move();
  return {
    app,
    rooms,
    config,
    [Symbol.asyncDispose]: () => ownedStack.disposeAsync(),
  };
}

if (import.meta.main) {
  process.on("uncaughtException", (err) => {
    console.error("Uncaught exception:", err);
    process.exit(1);
  });

  await using server = await createServer();
  const httpServer = serve({
    fetch: server.app.fetch,
    port: server.config.port,
    hostname: "::",
    serverOptions: {
      keepAliveTimeout: 65000,
      requestTimeout: 0,
    },
  });
  await once(httpServer, "listening");
  await using _http = httpServer;
  await using _rooms = {
    [Symbol.asyncDispose]: () => server.rooms.waitForShutdown(),
  };
  const { address, port } = httpServer.address() as AddressInfo;
  console.log(`Server listening at http://[${address}]:${port}`);

  const { promise, resolve } = Promise.withResolvers<void>();
  for (const signal of ["SIGINT", "SIGTERM", "SIGQUIT"] as const) {
    process.on(signal, () => resolve());
  }
  await promise;
}

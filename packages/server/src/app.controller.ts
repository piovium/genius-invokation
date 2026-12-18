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
import { ImATeapotException, ServiceUnavailableException } from "./errors";
import { CORE_VERSION, CURRENT_VERSION, VERSIONS } from "@gi-tcg/core";
import simpleGit, { type LogResult } from "simple-git";
import { redisService as redis, serverInstanceId } from "./services";

const git = simpleGit();

const fallbackGitLog = (): LogResult => {
  const latestLog: LogResult["latest"] = {
    message: "",
    hash: "unknown",
    author_email: "unknown@.local",
    author_name: "unknown",
    body: "",
    date: new Date().toISOString(),
    refs: "",
  };
  if (process.env.RAILWAY_SERVICE_NAME) {
    latestLog.message = process.env.RAILWAY_GIT_COMMIT_MESSAGE || "";
    latestLog.hash = process.env.RAILWAY_GIT_COMMIT_SHA || "unknown";
    latestLog.author_email = `${process.env.RAILWAY_SERVICE_NAME}@${process.env.RAILWAY_PUBLIC_DOMAIN}`;
    latestLog.author_name = process.env.RAILWAY_GIT_AUTHOR || "unknown";
    latestLog.refs = `HEAD -> ${process.env.RAILWAY_GIT_BRANCH}, origin/${process.env.RAILWAY_GIT_BRANCH}`;
  }
  return {
    latest: latestLog,
    all: [latestLog],
    total: 1,
  };
};

export const AppController = new Hono()
  .get("/version", async (c) => {
    const { latest } = await git.log({ maxCount: 1 }).catch(fallbackGitLog);
    return c.json({
      revision: latest,
      supportedGameVersions: VERSIONS,
      currentGameVersion: CURRENT_VERSION,
      coreVersion: CORE_VERSION,
    });
  })
  .get("/data_code_analyzer_result", async (c) => {
    const { analyzeResult } = await import("@gi-tcg/data-code-analyzer");
    c.header("Access-Control-Allow-Origin", "*");
    return c.json(analyzeResult);
  })
  .get("/teapot", () => {
    throw new ImATeapotException("I'm a teapot~");
  })
  .get("/hello", (c) => c.text("Hello World!"))
  .get("/healthz", async (c) => {
    if (redis && c.req.header("host") === process.env.HEALTHZ_HOST) {
      const activeRoomKeys = await redis.hkeys("meta:active_rooms");
      // Ignore rooms owned by this process so post-deploy continuous liveness
      // probes do not mark a live replica unhealthy or clear an active drain lock.
      const otherActiveRoomsCount = activeRoomKeys.filter(
        (key) => !key.startsWith(`${serverInstanceId}:`),
      ).length;
      if (otherActiveRoomsCount > 0) {
        await redis.set("meta:deploying", Date.now(), "EX", 1 * 60 * 60);
        throw new ServiceUnavailableException(
          `There are still ${otherActiveRoomsCount} active rooms.`,
        );
      }
      if (activeRoomKeys.length === 0) {
        await redis.del("meta:deploying");
      }
    }
    return c.body(null, 200);
  });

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

import { CORE_VERSION, CURRENT_VERSION, VERSIONS } from "@gi-tcg/core";
import { Hono } from "hono";
import simpleGit, { type LogResult } from "simple-git";
import type { ServerConfig } from "./config.ts";
import { httpError } from "./errors.ts";
import type { DeployCoordinator } from "./infra/deploy_coordinator.ts";

const git = simpleGit();

function createFallbackGitLog(config: ServerConfig): LogResult {
  const { railway } = config;
  const latestLog: LogResult["latest"] = railway
    ? {
        message: railway.gitCommitMessage || "",
        hash: railway.gitCommitSha || "unknown",
        author_email: `${railway.serviceName}@${railway.publicDomain}`,
        author_name: railway.gitAuthor || "unknown",
        body: "",
        date: new Date().toISOString(),
        refs: `HEAD -> ${railway.gitBranch}, origin/${railway.gitBranch}`,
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

export function createSystemRoutes(deps: {
  config: ServerConfig;
  deploy: DeployCoordinator;
}) {
  return new Hono()
    .get("/version", async (c) => {
      const { latest } = await git
        .log({ maxCount: 1 })
        .catch(() => createFallbackGitLog(deps.config));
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
      throw httpError(418, "I'm a teapot~");
    })
    .get("/hello", (c) => c.text("Hello World!"))
    .get("/healthz", async (c) => {
      const activeRoomsCount = await deps.deploy.checkHealthz(
        c.req.header("host"),
      );
      if (activeRoomsCount > 0) {
        throw httpError(
          503,
          `There are still ${activeRoomsCount} active rooms.`,
        );
      }
      return c.body(null, 200);
    });
}

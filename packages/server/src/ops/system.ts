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
import console from "node:console";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { CORE_VERSION, CURRENT_VERSION, VERSIONS } from "@gi-tcg/core";
import { Hono } from "hono";
import { acceptsGzip, httpError } from "../http.ts";
import type { DeployCoordinator } from "./deploy.ts";

const execFileAsync = promisify(execFile);
const gzipAsync = promisify(gzip);

interface RailwayInfo {
  serviceName: string;
  publicDomain?: string;
  deploymentId?: string;
  replicaId?: string;
  gitCommitMessage?: string;
  gitCommitSha?: string;
  gitAuthor?: string;
  gitBranch?: string;
}

interface GitRevision {
  hash: string;
  date: string;
  message: string;
  refs: string;
  body: string;
  author_name: string;
  author_email: string;
}

async function readGitRevision(
  railway: RailwayInfo | null,
): Promise<GitRevision> {
  const output = await execFileAsync("git", [
    "log",
    "-1",
    "--format=%H%x1f%aI%x1f%s%x1f%D%x1f%b%x1f%an%x1f%ae",
  ])
    .then(({ stdout }) => stdout.trim())
    .catch(() => null);

  if (output) {
    const [
      hash = "unknown",
      date = new Date().toISOString(),
      message = "",
      refs = "",
      body = "",
      author_name = "unknown",
      author_email = "unknown@.local",
    ] = output.split("\x1f");
    return { hash, date, message, refs, body, author_name, author_email };
  }

  return {
    message: railway?.gitCommitMessage || "",
    hash: railway?.gitCommitSha || "unknown",
    author_email: railway
      ? `${railway.serviceName}@${railway.publicDomain}`
      : "unknown@.local",
    author_name: railway?.gitAuthor || "unknown",
    body: "",
    date: new Date().toISOString(),
    refs: railway
      ? `HEAD -> ${railway.gitBranch}, origin/${railway.gitBranch}`
      : "",
  };
}

export function createSystemRoutes(deps: {
  railway: RailwayInfo | null;
  deploy: DeployCoordinator;
}) {
  // 进程生命周期内 git revision 不会改变，缓存一次避免每次请求 fork 子进程
  const revisionPromise = readGitRevision(deps.railway);

  return new Hono()
    .get("/version", async (c) =>
      c.json({
        revision: await revisionPromise,
        supportedGameVersions: VERSIONS,
        currentGameVersion: CURRENT_VERSION,
        coreVersion: CORE_VERSION,
      }),
    )
    .get("/data_code_analyzer_result", async (c) => {
      const { analyzeResult } = await import("@gi-tcg/data-code-analyzer");
      const json = JSON.stringify(analyzeResult);
      const gzipped = acceptsGzip(c);
      return c.body(
        gzipped ? await gzipAsync(json) : json,
        200,
        gzipped
          ? {
              "Access-Control-Allow-Origin": "*",
              "Content-Type": "application/json",
              "Content-Encoding": "gzip",
              Vary: "Accept-Encoding",
            }
          : {
              "Access-Control-Allow-Origin": "*",
              "Content-Type": "application/json",
            },
      );
    })
    .get("/teapot", () => {
      throw httpError(418, "I'm a teapot~");
    })
    .get("/hello", (c) => c.text("Hello World!"))
    .get("/healthz", async (c) => {
      const host = c.req.header("host");
      const result = await deps.deploy.checkHealthz(host);
      const blockingRoomsCount = result.otherActiveRoomIds.length;
      console.log(
        `[healthz] ${JSON.stringify({
          at: new Date().toISOString(),
          deploymentId: deps.railway?.deploymentId,
          replicaId: deps.railway?.replicaId,
          url: c.req.url,
          host,
          forwardedHost: c.req.header("x-forwarded-host"),
          forwardedFor: c.req.header("x-forwarded-for"),
          userAgent: c.req.header("user-agent"),
          ...result,
          status: blockingRoomsCount > 0 ? 503 : 200,
        })}`,
      );
      if (blockingRoomsCount > 0) {
        throw httpError(
          503,
          `There are still ${blockingRoomsCount} active rooms.`,
        );
      }
      return c.body(null, 200);
    });
}

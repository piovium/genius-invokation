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
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { createFrontendApp } from "./infra/frontend.ts";
import { createRuntime } from "./runtime.ts";

export async function startServer() {
  const runtime = await createRuntime();
  await using disposeStack = runtime.disposeStack;

  const frontendApp = await createFrontendApp(runtime.env.isProduction);
  const app = createApp(runtime, frontendApp);

  const { promise, resolve, reject } = Promise.withResolvers<AddressInfo>();
  const server = serve(
    {
      fetch: app.fetch,
      port: runtime.env.port,
      hostname: "::",
      serverOptions: {
        keepAliveTimeout: 65000,
        headersTimeout: 15_000,
        requestTimeout: 0,
      },
    },
    resolve,
  );
  server.once("error", reject);
  const { address, port } = await promise;
  server.off("error", reject);

  // LIFO disposal: drain active rooms before closing HTTP, draining tasks, Redis, and DB.
  disposeStack.use(server);
  disposeStack.use(runtime.rooms);

  const host =
    address === "::" || address === "0.0.0.0"
      ? "localhost"
      : address.includes(":")
        ? `[${address}]`
        : address;
  console.log(`Server listening at http://${host}:${port}`);
  if (!runtime.env.isProduction) {
    const dbMode = runtime.env.databaseUrl
      ? "PostgreSQL"
      : `PGlite (${runtime.env.pgliteDataDir ?? ".pglite"})`;
    const redisMode = runtime.env.redisUrl ? "on" : "off";
    const githubMode = runtime.env.github.clientId
      ? "on"
      : "off (dev-login enabled)";
    const s3Mode = runtime.env.s3 ? "on" : "off";
    console.log(
      `[dev] DB: ${dbMode} | Redis: ${redisMode} | GitHub OAuth: ${githubMode} | S3: ${s3Mode}`,
    );
  }
  return disposeStack.move();
}

if (import.meta.main) {
  const disposeStack = await startServer();
  let stopping = false;
  const onShutdown = () => {
    if (stopping) {
      return;
    }
    stopping = true;
    void disposeStack.disposeAsync().then(
      () => process.exit(0),
      (error) => {
        console.error(error);
        process.exit(1);
      },
    );
  };
  process.on("SIGINT", onShutdown);
  process.on("SIGTERM", onShutdown);
  process.on("SIGQUIT", onShutdown);
}

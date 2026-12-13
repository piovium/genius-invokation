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
import { createServer, loadConfig, type ServerConfig } from "./server.ts";

export async function startServer(config: ServerConfig = loadConfig()) {
  await using disposeStack = new AsyncDisposableStack();
  const serverRuntime = disposeStack.use(await createServer(config));

  const { promise, resolve, reject } = Promise.withResolvers<AddressInfo>();
  const httpServer = serve(
    {
      fetch: serverRuntime.app.fetch,
      port: config.port,
      hostname: "::",
      serverOptions: {
        keepAliveTimeout: 65000,
        requestTimeout: 0,
      },
    },
    resolve,
  );
  httpServer.once("error", reject);
  const { address, port } = await promise;
  httpServer.off("error", reject);
  disposeStack.use(httpServer);
  disposeStack.defer(() => serverRuntime.rooms.waitForShutdown());
  console.log(`Server listening at http://[${address}]:${port}`);
  return disposeStack.move();
}

if (import.meta.main) {
  process.on("uncaughtException", (err) => {
    console.error("Uncaught exception:", err);
    process.exit(1);
  });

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

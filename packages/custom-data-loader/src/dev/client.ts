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

import { MonacoLanguageClient } from "monaco-languageclient";
import {
  BrowserMessageReader,
  BrowserMessageWriter,
} from "vscode-languageclient/browser.js";
import * as vscode from "vscode";
import { completionMiddleware } from "@gi-tcg/gts-language-client-code/completion";
import { registerDecorations } from "@gi-tcg/gts-language-client-code/decoration";

function createClient(
  worker: Worker,
  name: string,
  documentSelector: string[],
  initializationOptions?: object,
) {
  return new MonacoLanguageClient({
    name,
    messageTransports: {
      reader: new BrowserMessageReader(worker),
      writer: new BrowserMessageWriter(worker),
    },
    clientOptions: {
      documentSelector,
      middleware: completionMiddleware,
      workspaceFolder: {
        index: 0,
        name: "workspace",
        uri: vscode.Uri.file("/workspace"),
      },
      initializationOptions,
    },
  });
}

export function startClient() {
  const tsWorker = new Worker(new URL("./ts.worker.ts", import.meta.url), {
    type: "module",
    name: "TypeScript Native",
  });
  const gtsWorker = new Worker(
    new URL("./gts.worker.ts", import.meta.url),
    {
      type: "module",
      name: "GamingTS",
    },
  );
  const tsClient = createClient(
    tsWorker,
    "TypeScript",
    ["gaming-ts", "typescript"],
    {
      runExternalCode: true,
    },
  );
  const gtsClient = createClient(gtsWorker, "GamingTS", ["gaming-ts"]);
  tsClient.registerFeature({
    // The static selector already synchronizes both languages.
    fillClientCapabilities(caps) {
      caps.textDocument!.synchronization!.dynamicRegistration = false;
    },
    initialize() {},
    clear() {},
    getState: () => ({ kind: "static" }),
  });

  let disposed = false;
  let decorations: vscode.Disposable[] = [];
  async function stop() {
    if (disposed) {
      return;
    }
    disposed = true;
    for (const decoration of decorations) {
      decoration.dispose();
    }
    await Promise.allSettled([gtsClient.dispose(), tsClient.dispose()]);
    gtsWorker.terminate();
    tsWorker.terminate();
  }
  function fail(error: unknown) {
    if (!disposed) {
      console.error("Language server unavailable", error);
      void stop();
    }
  }
  tsWorker.onerror = gtsWorker.onerror = (event) => fail(event.message);
  tsClient
    .start()
    .then(async () => {
      if (disposed) {
        return;
      }
      gtsClient.onRequest("gamingTs/typescriptApiConnection", () =>
        tsClient.sendRequest<{ pipe: string }>(
          "typescript/initializeAPIConnection",
        ),
      );
      await gtsClient.start();
      if (!disposed) {
        decorations = registerDecorations(vscode, gtsClient);
      }
    })
    .catch(fail);
  return stop;
}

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

import "@codingame/monaco-vscode-theme-defaults-default-extension";
import getKeybindingsServiceOverride from "@codingame/monaco-vscode-keybindings-service-override";
import * as monaco from "@codingame/monaco-vscode-editor-api";
import getBulkEditServiceOverride from "@codingame/monaco-vscode-bulk-edit-service-override";
import {
  RegisteredFileSystemProvider,
  RegisteredMemoryFile,
  registerFileSystemOverlay,
} from "@codingame/monaco-vscode-files-service-override";
import {
  MonacoVscodeApiWrapper,
  type MonacoVscodeApiConfig,
} from "monaco-languageclient/vscodeApiWrapper";
import {
  useWorkerFactory,
  Worker as WorkerConfig,
} from "monaco-languageclient/workerFactory";
import editorWorker from "@codingame/monaco-vscode-editor-api/esm/vs/editor/editor.worker.js?worker&url";
import textMateWorker from "@codingame/monaco-vscode-textmate-service-override/worker?worker&url";
import * as vscode from "vscode";
import { examplePath, workspaceFiles } from "./workspace";
import { startClient } from "./client";
import GTS_LANGUAGE_CONFIG from "./gts-language-configuration.json?raw";
import GTS_SYNTAXES from "./gts.tmLanguage.json?raw";

const GTS_LANGUAGE_ID = "gaming-ts";
const setupVscodeApiConfig = (): MonacoVscodeApiConfig => {
  const extensionFilesOrContents = new Map<string, string | URL>();
  extensionFilesOrContents.set(
    "/workspace/language-configuration.json",
    GTS_LANGUAGE_CONFIG,
  );
  extensionFilesOrContents.set(
    "/workspace/GamingTS.tmLanguage.json",
    GTS_SYNTAXES,
  );

  return {
    $type: "extended",
    viewsConfig: {
      $type: "EditorService",
    },
    workspaceConfig: {
      workspaceProvider: {
        trusted: true,
        workspace: { folderUri: vscode.Uri.file("/workspace") },
        open: async () => false,
      },
    },
    serviceOverrides: {
      ...getKeybindingsServiceOverride(),
      ...getBulkEditServiceOverride(),
    },
    userConfiguration: {
      json: JSON.stringify({
        "workbench.colorTheme": "Default Dark Modern",
        "workbench.colorCustomizations": {
          "debugTokenExpression.string": "#ce9178",
        },
        "editor.guides.bracketPairsHorizontal": "active",
        "editor.wordBasedSuggestions": "off",
        "editor.experimental.asyncTokenization": true,
      }),
    },
    monacoWorkerFactory: () =>
      useWorkerFactory({
        workerLoaders: {
          editorWorkerService: () =>
            new WorkerConfig(editorWorker, { type: "module" }),
          TextMateWorker: () =>
            new WorkerConfig(textMateWorker, { type: "module" }),
        },
      }),
    extensions: [
      {
        config: {
          name: "gts-monaco",
          publisher: "Guyutongxue",
          version: "0.0.0",
          engines: {
            vscode: "*",
          },
          contributes: {
            languages: [
              {
                id: GTS_LANGUAGE_ID,
                extensions: [".gts"],
                aliases: ["GamingTS", "gaming-ts", "gts"],
                configuration: "/workspace/language-configuration.json",
              },
            ],
            grammars: [
              {
                language: GTS_LANGUAGE_ID,
                scopeName: "source.gts",
                path: "/workspace/GamingTS.tmLanguage.json",
              },
            ],
          },
        },
        filesOrContents: extensionFilesOrContents,
      },
    ],
  };
};

export async function setupEditor(container: HTMLElement, initialCode: string) {
  const files = new RegisteredFileSystemProvider(false);
  for (const [path, text] of Object.entries(workspaceFiles(initialCode))) {
    files.registerFile(new RegisteredMemoryFile(monaco.Uri.file(path), text));
  }
  const overlay = registerFileSystemOverlay(1, files);
  const wrapper = new MonacoVscodeApiWrapper(setupVscodeApiConfig());
  await wrapper.start();
  monaco.languages.register({ id: "typescript", extensions: [".ts"] });
  const editor = monaco.editor.create(container, {
    model: null,
    automaticLayout: true,
    minimap: { enabled: false },
    wordBasedSuggestions: "off",
  });
  const model = monaco.editor.createModel(
    initialCode,
    GTS_LANGUAGE_ID,
    monaco.Uri.file(examplePath),
  );
  editor.setModel(model);
  const stop = startClient();
  editor.onDidDispose(() => {
    void stop();
    model.dispose();
    overlay.dispose();
  });
  return editor;
}

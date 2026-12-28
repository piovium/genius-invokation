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

import { createLanguageServer } from "tsgo-browser-languageserver";
import wasm from "tsgo-browser-languageserver/tsc.wasm?url";
import { createMapper } from "@gi-tcg/gts-content-mapper";
import { workspaceFiles } from "./workspace";

const mapper = createMapper();

const server = createLanguageServer({
  wasm,
  // The client supplies the current editor contents via textDocument/didOpen.
  files: workspaceFiles("", mapper),
  mappers: [mapper],
  enableAPI: true,
  onMapperError: (name, method, error) => console.error(name, method, error),
  postMessage: (message) => self.postMessage(message),
}).catch((error) => self.reportError(error));

self.onmessage = async ({ data }) => (await server)?.send(data);

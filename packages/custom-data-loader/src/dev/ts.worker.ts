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

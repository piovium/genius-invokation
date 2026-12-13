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

import { hash } from "node:crypto";
import { glob, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { IS_BETA, WEB_CLIENT_BASE_PATH } from "@gi-tcg/config";
import { Hono, type Handler } from "hono";
import { etag } from "hono/etag";
import mime from "mime";
import { acceptsGzip } from "../http.ts";

const gzipAsync = promisify(gzip);
const PUBLIC_DIR = path.resolve(import.meta.dirname, "../../public");
const COMPRESSIBLE_MIME_REGEX =
  /^(?:text\/|application\/(?:javascript|json|manifest\+json|xml)|image\/svg\+xml)\b/i;

async function createAssetHandler(
  buffer: NonSharedBuffer,
  type: string,
  cacheControl: string,
): Promise<Handler> {
  const tag = `"${hash("sha1", buffer, "hex")}"`;
  const compressed =
    buffer.byteLength >= 1024 && COMPRESSIBLE_MIME_REGEX.test(type)
      ? await gzipAsync(buffer)
      : null;
  const weakTag = `W/${tag}`;
  return (c) => {
    c.header("Cache-Control", cacheControl);
    c.header("Content-Type", type);
    if (compressed) {
      c.header("Vary", "Accept-Encoding");
      if (acceptsGzip(c.req.header("Accept-Encoding"))) {
        c.header("Content-Encoding", "gzip");
        c.header("ETag", weakTag);
        return c.body(compressed);
      }
    }
    c.header("ETag", tag);
    return c.body(buffer);
  };
}

export async function createFrontendApp(isProduction: boolean) {
  const frontendApp = new Hono().use(etag());
  if (!isProduction) {
    return frontendApp;
  }

  const indexHtml = await readFile(
    path.join(PUBLIC_DIR, "index.html"),
    "utf8",
  ).catch((cause) => {
    throw new Error(
      `Cannot read frontend index.html in ${PUBLIC_DIR}; build server and its dependencies before starting production.`,
      { cause },
    );
  });

  for await (const entry of glob("**/*", {
    cwd: PUBLIC_DIR,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) {
      continue;
    }
    const filepath = path.join(entry.parentPath, entry.name);
    const name = path.relative(PUBLIC_DIR, filepath).replaceAll(path.sep, "/");
    if (name === "index.html") {
      continue;
    }
    frontendApp.get(
      `${WEB_CLIENT_BASE_PATH}${name}`,
      await createAssetHandler(
        await readFile(filepath),
        mime.getType(name) ?? "application/octet-stream",
        name === "sw.js"
          ? "public, no-cache, must-revalidate"
          : "public, max-age=31536000, immutable",
      ),
    );
  }

  const indexHtmlBuffer = Buffer.from(
    indexHtml
      .replace(
        "<!-- server:head -->",
        IS_BETA ? '<meta name="robots" content="noindex">' : "",
      )
      .replace("<!-- server:body -->", ""),
  );
  const indexHtmlHandler = await createAssetHandler(
    indexHtmlBuffer,
    "text/html",
    "public, no-cache, must-revalidate",
  );
  frontendApp.get(
    WEB_CLIENT_BASE_PATH.replace(/(.+)\/$/, "$1"),
    indexHtmlHandler,
  );
  frontendApp.get(`${WEB_CLIENT_BASE_PATH}*`, indexHtmlHandler);
  return frontendApp;
}

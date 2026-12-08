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

import { createHash } from "node:crypto";
import { glob, readFile } from "node:fs/promises";
import path from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { IS_BETA, WEB_CLIENT_BASE_PATH } from "@gi-tcg/config";
import { Hono, type Context } from "hono";
import { getMimeType } from "hono/utils/mime";

const HTML_INJECTION_PLACEHOLDERS = {
  head: "<!-- server:head -->",
  body: "<!-- server:body -->",
} as const;

const PUBLIC_DIR = path.resolve(import.meta.dirname, "../public");
const MIN_COMPRESS_BYTES = 1024;
const TEXT_MIME_RE =
  /^(?:text\/|application\/(?:javascript|json|manifest\+json)|image\/svg\+xml)/i;

type BinaryBody = Uint8Array<ArrayBuffer>;

interface PreparedAsset {
  readonly contentType: string;
  readonly cacheControl: string;
  readonly etag: string;
  readonly raw: BinaryBody;
  readonly br: BinaryBody | null;
  readonly gzip: BinaryBody | null;
}

function toView(buf: Buffer): BinaryBody {
  return new Uint8Array(
    buf.buffer as ArrayBuffer,
    buf.byteOffset,
    buf.byteLength,
  );
}

function compressIfSmaller(raw: Buffer, compressed: Buffer): BinaryBody | null {
  return compressed.byteLength < raw.byteLength * 0.9
    ? toView(compressed)
    : null;
}

function prepareAsset(
  rawBuffer: Buffer,
  contentType: string,
  cacheControl: string,
): PreparedAsset {
  const etag = `"${createHash("sha1").update(rawBuffer).digest("hex")}"`;
  const compressible =
    rawBuffer.byteLength >= MIN_COMPRESS_BYTES &&
    TEXT_MIME_RE.test(contentType);

  return {
    contentType,
    cacheControl,
    etag,
    raw: toView(rawBuffer),
    br: compressible
      ? compressIfSmaller(
          rawBuffer,
          brotliCompressSync(rawBuffer, {
            params: { [constants.BROTLI_PARAM_QUALITY]: 6 },
          }),
        )
      : null,
    gzip: compressible
      ? compressIfSmaller(rawBuffer, gzipSync(rawBuffer, { level: 6 }))
      : null,
  };
}

function etagMatches(header: string | undefined, etag: string): boolean {
  if (!header) {
    return false;
  }
  const trimmed = header.trim();
  if (trimmed === "*") {
    return true;
  }
  return trimmed.split(",").some((candidate) => {
    const tag = candidate.trim();
    return tag === etag || tag === `W/${etag}`;
  });
}

function serveAsset(c: Context, asset: PreparedAsset) {
  c.header("ETag", asset.etag);
  c.header("Cache-Control", asset.cacheControl);
  if (asset.br || asset.gzip) {
    c.header("Vary", "Accept-Encoding");
  }
  if (etagMatches(c.req.header("if-none-match"), asset.etag)) {
    return c.body(null, 304);
  }

  c.header("Content-Type", asset.contentType);
  const acceptEncoding = c.req.header("accept-encoding") ?? "";
  if (asset.br && /\bbr\b/i.test(acceptEncoding)) {
    c.header("Content-Encoding", "br");
    return c.body(asset.br);
  }
  if (asset.gzip && /\bgzip\b/i.test(acceptEncoding)) {
    c.header("Content-Encoding", "gzip");
    return c.body(asset.gzip);
  }
  return c.body(asset.raw);
}

export function injectHtml(
  html: string,
  injections: Partial<Record<keyof typeof HTML_INJECTION_PLACEHOLDERS, string>>,
) {
  return (
    Object.keys(HTML_INJECTION_PLACEHOLDERS) as Array<
      keyof typeof HTML_INJECTION_PLACEHOLDERS
    >
  ).reduce(
    (result, position) =>
      result.replace(
        HTML_INJECTION_PLACEHOLDERS[position],
        injections[position] ?? "",
      ),
    html,
  );
}

export async function createFrontendApp(isProduction: boolean) {
  const app = new Hono();
  if (!isProduction) {
    return app;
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

  const entries = await Array.fromAsync(
    glob("**/*", { cwd: PUBLIC_DIR, withFileTypes: true }),
  );
  const preparedAssets = await Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .flatMap((entry) => {
        const filepath = path.join(entry.parentPath, entry.name);
        const name = path
          .relative(PUBLIC_DIR, filepath)
          .replaceAll(path.sep, "/");
        if (name === "index.html") {
          return [];
        }
        return [
          readFile(filepath).then((rawBuffer) => ({
            name,
            asset: prepareAsset(
              rawBuffer,
              getMimeType(name) ?? "application/octet-stream",
              name === "sw.js"
                ? "public, no-cache, must-revalidate"
                : "public, max-age=31536000, immutable",
            ),
          })),
        ];
      }),
  );
  for (const { name, asset } of preparedAssets) {
    app.get(`${WEB_CLIENT_BASE_PATH}${name}`, (c) => serveAsset(c, asset));
  }

  const indexHtmlContent = injectHtml(indexHtml, {
    head: IS_BETA ? '<meta name="robots" content="noindex">' : "",
  });
  const indexAsset = prepareAsset(
    Buffer.from(indexHtmlContent, "utf8"),
    "text/html",
    "public, no-cache, must-revalidate",
  );
  const indexHtmlHandler = (c: Context) => serveAsset(c, indexAsset);
  const baseNoSuffix = WEB_CLIENT_BASE_PATH.replace(/(.+)\/$/, "$1");
  app.get(baseNoSuffix, indexHtmlHandler);
  app.get(`${WEB_CLIENT_BASE_PATH}*`, indexHtmlHandler);
  return app;
}

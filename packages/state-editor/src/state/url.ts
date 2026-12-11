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
// along with this program.  If not, see <http://www.gnu.org/licenses/>.

import {
  CURRENT_VERSION,
  serializeGameStateLog,
  type GameData,
  type GameState,
} from "@gi-tcg/core";
import { parseStateSnapshot, type SnapshotParseResult } from "./snapshot";
import {
  decodeCompactV1,
  encodeCompactV1,
  getV0FallbackReason,
  type V0FallbackReason,
} from "./urlCodecV1";
import {
  DEFAULT_URL_STATE_PARAM,
  V0_PREFIX,
  V1_PREFIX,
  buildStateShareUrl,
  extractStateTokenFromInput,
  readStateHashParam,
} from "./urlHash";

export {
  DEFAULT_URL_STATE_PARAM,
  buildStateShareUrl,
  extractStateTokenFromInput,
  readStateHashParam,
};

const MAX_TOKEN_CHARS = 128_000;
const MAX_DECOMPRESSED_BYTES = 1_048_576;

export interface EncodedStateUrlResult {
  readonly token: string;
  readonly format: "v1" | "v0";
  readonly fallbackReason?: V0FallbackReason;
  readonly length: number;
}

function toBase64Url(bytes: Uint8Array): string {
  const chunkSize = 8192;
  const chunkCount = Math.ceil(bytes.length / chunkSize);
  const binary = Array.from({ length: chunkCount }, (_, index) => {
    const start = index * chunkSize;
    return String.fromCharCode(...bytes.subarray(start, start + chunkSize));
  }).join("");
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function fromBase64Url(encoded: string): Uint8Array {
  if (!/^[A-Za-z0-9\-_]+$/.test(encoded)) {
    throw new Error("Invalid base64url characters in state token.");
  }
  const padded = encoded
    .replaceAll("-", "+")
    .replaceAll("_", "/")
    .padEnd(Math.ceil(encoded.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}

async function deflateRawCompress(text: string): Promise<Uint8Array> {
  const encoded = new TextEncoder().encode(text);
  const compressedStream = new Blob([encoded])
    .stream()
    .pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(compressedStream).arrayBuffer());
}

async function deflateRawDecompress(bytes: Uint8Array): Promise<string> {
  const decompressedStream = new Blob([new Uint8Array(bytes)])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = decompressedStream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > MAX_DECOMPRESSED_BYTES) {
        await reader.cancel();
        throw new Error("Compressed state exceeds safety limit.");
      }
      chunks.push(value);
    }
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  chunks.forEach((chunk) => {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  });
  return new TextDecoder().decode(combined);
}

/** Encode a {@link GameState} into a URL-safe compressed token along with encoding metadata. */
export async function encodeStateUrlWithMeta(
  state: GameState,
  version: string = CURRENT_VERSION,
): Promise<EncodedStateUrlResult> {
  const fallbackReason = getV0FallbackReason(state);
  if (fallbackReason) {
    const payload = JSON.stringify({
      gv: version,
      ...serializeGameStateLog([{ state, canResume: true }]),
    });
    const compressed = await deflateRawCompress(payload);
    const token = `${V0_PREFIX}${toBase64Url(compressed)}`;
    return {
      token,
      format: "v0",
      fallbackReason,
      length: token.length,
    };
  }

  const compactJson = JSON.stringify(encodeCompactV1(state, version));
  const compressed = await deflateRawCompress(compactJson);
  const token = `${V1_PREFIX}${toBase64Url(compressed)}`;
  return {
    token,
    format: "v1",
    length: token.length,
  };
}

/** Encode a {@link GameState} into a URL-safe compressed token (`v1.<b64>` or `v0.<b64>`). */
export async function encodeStateUrlToken(
  state: GameState,
  version: string = CURRENT_VERSION,
): Promise<string> {
  return (await encodeStateUrlWithMeta(state, version)).token;
}

/** Decode a URL-safe state token (`v1.<b64>` or `v0.<b64>`) back into a {@link GameState}. */
export async function decodeStateUrlToken(
  token: string,
  fallbackData: GameData,
): Promise<SnapshotParseResult> {
  const trimmed = token.trim();
  if (!trimmed) {
    return { ok: false, error: "Empty state token." };
  }
  if (trimmed.length > MAX_TOKEN_CHARS) {
    return { ok: false, error: "State token exceeds maximum allowed length." };
  }

  try {
    if (trimmed.startsWith(V0_PREFIX)) {
      const text = await deflateRawDecompress(
        fromBase64Url(trimmed.slice(V0_PREFIX.length)),
      );
      return parseStateSnapshot(text, fallbackData);
    }
    if (trimmed.startsWith(V1_PREFIX)) {
      const text = await deflateRawDecompress(
        fromBase64Url(trimmed.slice(V1_PREFIX.length)),
      );
      return decodeCompactV1(JSON.parse(text) as unknown, fallbackData);
    }
    return { ok: false, error: "Unsupported state token prefix." };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

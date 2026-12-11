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
  VERSIONS,
  deserializeGameStateLog,
  serializeGameStateLog,
  type GameData,
  type GameState,
  type Version,
} from "@gi-tcg/core";
import getData from "@gi-tcg/data";

export const DEFAULT_URL_STATE_PARAM = "state";
const V0_PREFIX = "v0.";
const MAX_TOKEN_CHARS = 128_000;
const MAX_DECOMPRESSED_BYTES = 1_048_576;

export interface ResolvedSnapshotVersion {
  readonly version: string | undefined;
  readonly supportedVersion: Version | undefined;
  readonly versionWarning: string | undefined;
  readonly data: GameData;
}

export type SnapshotParseResult =
  | {
      readonly ok: true;
      readonly value: GameState;
      readonly version?: string;
      readonly versionWarning?: string;
    }
  | { readonly ok: false; readonly error: string };

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeGameVersion(raw: string): string {
  return raw.replace(/^official\//, "");
}

export function resolveSnapshotGameData(
  rawVersion: string | undefined,
  fallbackData: GameData,
): ResolvedSnapshotVersion {
  const normalized = rawVersion ? normalizeGameVersion(rawVersion) : undefined;
  const supported =
    typeof normalized === "string" &&
    (VERSIONS as readonly string[]).includes(normalized)
      ? (normalized as Version)
      : undefined;
  return {
    version: normalized,
    supportedVersion: supported,
    versionWarning: normalized && !supported ? normalized : undefined,
    data: supported ? getData(supported) : fallbackData,
  };
}

/** Serialize a {@link GameState} into a formatted resumable snapshot JSON string. */
export function serializeStateSnapshot(
  state: GameState,
  version: string = CURRENT_VERSION,
): string {
  return JSON.stringify(
    {
      gv: version,
      ...serializeGameStateLog([{ state, canResume: true }]),
    },
    null,
    2,
  );
}

/** Parse and deserialize a resumable snapshot or game-state log JSON string into a {@link GameState}. */
export function parseStateSnapshot(
  raw: string,
  fallbackData: GameData,
): SnapshotParseResult {
  const parsed = (() => {
    try {
      return { ok: true as const, value: JSON.parse(raw) as unknown };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  })();
  if (!parsed.ok) {
    return parsed;
  }

  const root = parsed.value;
  if (
    !isRecord(root) ||
    !Array.isArray(root.store) ||
    !Array.isArray(root.log) ||
    root.log.length === 0
  ) {
    return { ok: false, error: "No game state entry found in JSON." };
  }

  const rawVersion =
    "gv" in root && typeof root.gv === "string" ? root.gv : undefined;
  const {
    version,
    versionWarning,
    data: resolvedData,
  } = resolveSnapshotGameData(rawVersion, fallbackData);

  try {
    const entries = deserializeGameStateLog(resolvedData, {
      v: "v" in root && typeof root.v === "string" ? root.v : "",
      store: root.store,
      log: root.log,
    });
    const latest = entries.findLast((entry) => Boolean(entry.state));
    if (
      !latest ||
      !Array.isArray(latest.state.players) ||
      latest.state.players.length !== 2
    ) {
      return { ok: false, error: "No game state entry found in JSON." };
    }
    return {
      ok: true,
      value: latest.state,
      ...(version ? { version } : {}),
      ...(versionWarning ? { versionWarning } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function buildStateShareUrl(
  baseUrl: string,
  token: string,
  param: string = DEFAULT_URL_STATE_PARAM,
): string {
  const url = new URL(baseUrl);
  url.hash = `${encodeURIComponent(param)}=${token}`;
  return url.toString();
}

export function extractStateTokenFromInput(
  input: string,
  paramNames: readonly string[] = ["state", "editor", "play"],
): string | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.startsWith(V0_PREFIX)) {
    return trimmed;
  }
  const hashIndex = trimmed.indexOf("#");
  const fragment =
    hashIndex !== -1
      ? trimmed.slice(hashIndex + 1)
      : trimmed.startsWith("?")
        ? trimmed.slice(1)
        : trimmed;
  if (!fragment.includes("=")) {
    return null;
  }
  const params = new URLSearchParams(fragment);
  return (
    paramNames
      .map((name) => params.get(name)?.trim() ?? "")
      .find((candidate) => candidate.startsWith(V0_PREFIX)) ?? null
  );
}

/** Read a `#play=...`, `#editor=...`, or `#state=...` entry from a location hash. */
export function readStateHashParam(
  hash: string,
): { readonly mode: "editor" | "play"; readonly token: string } | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw) {
    return null;
  }
  const params = new URLSearchParams(raw);
  const playToken = params.get("play")?.trim();
  if (playToken) {
    return { mode: "play", token: playToken };
  }
  const editorToken = (params.get("editor") ?? params.get("state"))?.trim();
  if (editorToken) {
    return { mode: "editor", token: editorToken };
  }
  return null;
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

/** Encode a {@link GameState} into a URL-safe compressed `v0.<b64>` token reusing core log serialization. */
export async function encodeStateUrlToken(
  state: GameState,
  version: string = CURRENT_VERSION,
): Promise<string> {
  const payload = JSON.stringify({
    gv: version,
    ...serializeGameStateLog([{ state, canResume: true }]),
  });
  return `${V0_PREFIX}${toBase64Url(await deflateRawCompress(payload))}`;
}

/** Decode a URL-safe state token (`v0.<b64>`) back into a {@link GameState}. */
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
  if (!trimmed.startsWith(V0_PREFIX)) {
    return { ok: false, error: "Unsupported state token prefix." };
  }
  try {
    const text = await deflateRawDecompress(
      fromBase64Url(trimmed.slice(V0_PREFIX.length)),
    );
    return parseStateSnapshot(text, fallbackData);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

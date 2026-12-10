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
import { isRecord } from "./schema";

export type SnapshotParseResult =
  | {
      readonly ok: true;
      readonly value: GameState;
      readonly version?: string;
      readonly versionWarning?: string;
    }
  | { readonly ok: false; readonly error: string };

/** Serialize a single {@link GameState} into a formatted resumable snapshot JSON string. */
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
    "gv" in root && typeof root.gv === "string"
      ? root.gv.replace(/^official\//, "")
      : undefined;
  const isSupportedVersion =
    typeof rawVersion === "string" &&
    (VERSIONS as readonly string[]).includes(rawVersion);
  const resolvedData = isSupportedVersion
    ? getData(rawVersion as Version)
    : fallbackData;
  const versionWarning =
    rawVersion && !isSupportedVersion ? rawVersion : undefined;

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
      ...(rawVersion ? { version: rawVersion } : {}),
      ...(versionWarning ? { versionWarning } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

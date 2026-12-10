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
  deserializeGameStateLog,
  serializeGameStateLog,
  type GameData,
  type GameState,
} from "@gi-tcg/core";

export type SnapshotParseError =
  | { readonly kind: "invalidJson"; readonly message: string }
  | { readonly kind: "emptySnapshot" }
  | { readonly kind: "deserializeFailed"; readonly message: string };

export type SnapshotParseResult =
  | { readonly ok: true; readonly value: GameState }
  | { readonly ok: false; readonly error: SnapshotParseError };

function toSerializedLog(
  value: unknown,
): ReturnType<typeof serializeGameStateLog> | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("store" in value) ||
    !Array.isArray(value.store) ||
    !("log" in value) ||
    !Array.isArray(value.log)
  ) {
    return null;
  }
  return {
    v: "v" in value && typeof value.v === "string" ? value.v : "",
    store: value.store,
    log: value.log,
  };
}

/** Serialize a single {@link GameState} into a formatted resumable snapshot JSON string. */
export function serializeStateSnapshot(state: GameState): string {
  return JSON.stringify(
    serializeGameStateLog([{ state, canResume: true }]),
    null,
    2,
  );
}

/** Parse and deserialize a resumable snapshot or game-state log JSON string into a {@link GameState}. */
export function parseStateSnapshot(
  raw: string,
  data: GameData,
): SnapshotParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      ok: false,
      error: {
        kind: "invalidJson",
        message: Error.isError(error) ? error.message : String(error),
      },
    };
  }
  const serialized = toSerializedLog(parsed);
  if (!serialized) {
    return { ok: false, error: { kind: "emptySnapshot" } };
  }
  try {
    const entries = deserializeGameStateLog(data, serialized);
    const latest = entries.findLast(
      (entry) =>
        Boolean(entry.state) &&
        Array.isArray(entry.state.players) &&
        entry.state.players.length === 2,
    );
    if (!latest) {
      return { ok: false, error: { kind: "emptySnapshot" } };
    }
    return { ok: true, value: latest.state };
  } catch (error) {
    return {
      ok: false,
      error: {
        kind: "deserializeFailed",
        message: Error.isError(error) ? error.message : String(error),
      },
    };
  }
}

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
  StateSymbol,
  deserializeGameStateLog,
  serializeGameStateLog,
  type AnyState,
  type GameData,
  type GameState,
} from "@gi-tcg/core";
import { isRecord } from "./schema";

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
    !isRecord(value) ||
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

function validateAndNormalizeEntity(raw: unknown): string | null {
  if (!isRecord(raw) || !isRecord(raw.definition) || !isRecord(raw.variables)) {
    return "Invalid entity state or unknown entity definition";
  }
  if (!Array.isArray(raw.attachments)) {
    return "Entity attachments must be an array";
  }
  Reflect.set(raw, StateSymbol, "entity");
  for (const attachment of raw.attachments) {
    if (
      !isRecord(attachment) ||
      !isRecord(attachment.definition) ||
      !isRecord(attachment.variables)
    ) {
      return "Invalid attachment state or unknown attachment definition";
    }
    Reflect.set(attachment, StateSymbol, "attachment");
  }
  return null;
}

function validateAndNormalizeRemovedItem(item: unknown): string | null {
  if (!isRecord(item) || !isRecord(item.definition) || !isRecord(item.variables)) {
    return "Invalid removed entity state or unknown definition";
  }
  if (Array.isArray(item.entities)) {
    Reflect.set(item, StateSymbol, "character");
    for (const entity of item.entities) {
      const err = validateAndNormalizeEntity(entity);
      if (err) {
        return err;
      }
    }
    return null;
  }
  if (Array.isArray(item.attachments)) {
    return validateAndNormalizeEntity(item);
  }
  Reflect.set(item, StateSymbol, "attachment");
  return null;
}

function validateAndNormalizeState(state: unknown): string | null {
  if (
    !isRecord(state) ||
    !isRecord(state.config) ||
    !isRecord(state.iterators) ||
    !Array.isArray(state.players) ||
    state.players.length !== 2 ||
    !Array.isArray(state.extensions)
  ) {
    return "Missing required game state fields";
  }
  Reflect.set(state, StateSymbol, "game");

  for (const extension of state.extensions) {
    if (!isRecord(extension) || !isRecord(extension.definition)) {
      return "Invalid extension state or unknown extension definition";
    }
    Reflect.set(extension, StateSymbol, "extension");
  }

  for (const player of state.players) {
    if (
      !isRecord(player) ||
      !Array.isArray(player.characters) ||
      !Array.isArray(player.initialPile) ||
      !Array.isArray(player.pile) ||
      !Array.isArray(player.hands) ||
      !Array.isArray(player.supports) ||
      !Array.isArray(player.summons) ||
      !Array.isArray(player.combatStatuses) ||
      !Array.isArray(player.dice) ||
      !Array.isArray(player.removedEntities) ||
      !(player.roundSkillLog instanceof Map)
    ) {
      return "Invalid player structure";
    }
    Reflect.set(player, StateSymbol, "player");

    for (const def of player.initialPile) {
      if (!isRecord(def)) {
        return "Unknown initialPile card definition";
      }
    }

    for (const character of player.characters) {
      if (character === null) {
        continue;
      }
      if (
        !isRecord(character) ||
        !isRecord(character.definition) ||
        !isRecord(character.variables) ||
        !Array.isArray(character.entities)
      ) {
        return "Invalid character state or unknown character definition";
      }
      Reflect.set(character, StateSymbol, "character");
      for (const entity of character.entities) {
        const err = validateAndNormalizeEntity(entity);
        if (err) {
          return err;
        }
      }
    }

    for (const list of [
      player.pile,
      player.hands,
      player.supports,
      player.summons,
      player.combatStatuses,
    ]) {
      for (const entity of list) {
        const err = validateAndNormalizeEntity(entity);
        if (err) {
          return err;
        }
      }
    }

    for (const removed of player.removedEntities as AnyState[]) {
      const err = validateAndNormalizeRemovedItem(removed);
      if (err) {
        return err;
      }
    }
  }

  return null;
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
    const latest = entries.findLast((entry) => Boolean(entry.state));
    if (!latest) {
      return { ok: false, error: { kind: "emptySnapshot" } };
    }
    const structuralError = validateAndNormalizeState(latest.state);
    if (structuralError) {
      return {
        ok: false,
        error: { kind: "deserializeFailed", message: structuralError },
      };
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

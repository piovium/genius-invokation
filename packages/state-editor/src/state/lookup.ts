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
  type AnyState,
  type AttachmentState,
  type CharacterState,
  type EntityState,
  type GameState,
} from "@gi-tcg/core";
import type { Draft } from "immer";
import type {
  CharacterEnergyInfo,
  LoosePlayerState,
  PlayerIndex,
} from "./types";

const CORE_CHARACTER_VARIABLE_KEYS = new Set([
  "health",
  "energy",
  "maxHealth",
  "maxEnergy",
  "aura",
  "alive",
]);

export function getPlayer(
  state: GameState,
  who: PlayerIndex,
): LoosePlayerState {
  return state.players[who];
}

function findInEntities(
  entities: readonly AnyState[],
  id: number,
): AnyState | null {
  for (const entity of entities) {
    if (entity.id === id) {
      return entity;
    }
    if ("attachments" in entity) {
      for (const attachment of entity.attachments) {
        if (attachment.id === id) {
          return attachment;
        }
      }
    }
  }
  return null;
}

export function findEntityById(
  state: GameState,
  id: number,
): AnyState | null {
  for (const player of state.players) {
    for (const character of player.characters) {
      if (!character) {
        continue;
      }
      if (character.id === id) {
        return character;
      }
      const inCharEntities = findInEntities(character.entities, id);
      if (inCharEntities) {
        return inCharEntities;
      }
    }
    for (const area of [
      player.combatStatuses,
      player.summons,
      player.supports,
      player.hands,
      player.pile,
      player.removedEntities,
    ]) {
      const found = findInEntities(area, id);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

export function getCharacter(
  state: Draft<GameState>,
  id: number,
): Draft<CharacterState> | null;
export function getCharacter(
  state: GameState,
  id: number,
): CharacterState | null;
export function getCharacter(
  state: GameState,
  id: number,
): CharacterState | null {
  const target = findEntityById(state, id);
  return target && target[StateSymbol] === "character" ? target : null;
}

export function getEntity(
  state: Draft<GameState>,
  id: number,
): Draft<EntityState> | null;
export function getEntity(state: GameState, id: number): EntityState | null;
export function getEntity(state: GameState, id: number): EntityState | null {
  const target = findEntityById(state, id);
  return target && target[StateSymbol] === "entity" ? target : null;
}

export function getAttachment(
  state: Draft<GameState>,
  id: number,
): Draft<AttachmentState> | null;
export function getAttachment(
  state: GameState,
  id: number,
): AttachmentState | null;
export function getAttachment(
  state: GameState,
  id: number,
): AttachmentState | null {
  const target = findEntityById(state, id);
  return target && target[StateSymbol] === "attachment" ? target : null;
}

export function getCharacterEnergy(
  character: CharacterState,
): CharacterEnergyInfo {
  const special = character.definition.specialEnergy;
  if (special) {
    return {
      variableName: special.variableName,
      current: character.variables[special.variableName] ?? 0,
      max: special.slotSize,
      isSpecial: true,
    };
  }
  return {
    variableName: "energy",
    current: character.variables.energy,
    max: character.variables.maxEnergy,
    isSpecial: false,
  };
}

export function isCharacterDefeated(character: CharacterState): boolean {
  return character.variables.alive === 0;
}

export function getExtraCharacterVariables(
  character: CharacterState,
): [string, number | undefined][] {
  const specialVar = character.definition.specialEnergy?.variableName;
  return Object.entries(character.variables).filter(
    ([key]) => !CORE_CHARACTER_VARIABLE_KEYS.has(key) && key !== specialVar,
  );
}

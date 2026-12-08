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

import type {
  AnyState,
  AttachmentState,
  CharacterState,
  EntityState,
  GameState,
} from "@gi-tcg/core";
import type { Draft } from "immer";
import { createTranslator, type Locale } from "../i18n";
import { SPECIAL_ENERGY_KEYS } from "./constants";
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
      for (const entity of character.entities) {
        if (entity.id === id) {
          return entity;
        }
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
      for (const entity of area) {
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
export function getCharacter(state: GameState, id: number): unknown {
  const target = findEntityById(state, id);
  if (target?.definition.type !== "character") {
    return null;
  }
  return target;
}

export function getEntity(
  state: Draft<GameState>,
  id: number,
): Draft<EntityState> | null;
export function getEntity(state: GameState, id: number): EntityState | null;
export function getEntity(state: GameState, id: number): unknown {
  const target = findEntityById(state, id);
  if (
    !target ||
    target.definition.type === "character" ||
    target.definition.type === "attachment"
  ) {
    return null;
  }
  return target;
}

export function getAttachment(
  state: Draft<GameState>,
  id: number,
): Draft<AttachmentState> | null;
export function getAttachment(
  state: GameState,
  id: number,
): AttachmentState | null;
export function getAttachment(state: GameState, id: number): unknown {
  const target = findEntityById(state, id);
  if (target?.definition.type !== "attachment") {
    return null;
  }
  return target;
}

export function getCharacterEnergy(
  character: CharacterState,
  locale: Locale = "zh-CN",
): CharacterEnergyInfo {
  const t = createTranslator(locale);
  const special = character.definition.specialEnergy;
  if (special) {
    const labelKey = SPECIAL_ENERGY_KEYS[special.variableName];
    const label = labelKey ? t(labelKey) : t("energy.specialFallback");
    return {
      variableName: special.variableName,
      label,
      maxLabel: t("energy.maxPrefix", { label }),
      current: character.variables[special.variableName] ?? 0,
      max: special.slotSize,
      isSpecial: true,
    };
  }
  return {
    variableName: "energy",
    label: t("energy.default"),
    maxLabel: t("energy.defaultMax"),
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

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
import type {
  CharacterEnergyInfo,
  CoreCharacterVariableKey,
  EntityListTarget,
  MutableDraft,
} from "./types";

const CORE_CHARACTER_VARIABLE_MAP = {
  health: true,
  energy: true,
  maxHealth: true,
  maxEnergy: true,
  aura: true,
  alive: true,
} as const satisfies Record<CoreCharacterVariableKey, true>;

export const CORE_CHARACTER_VARIABLE_KEYS = new Set<string>(
  Object.keys(CORE_CHARACTER_VARIABLE_MAP),
);

export function isSameEntityListTarget(
  a: EntityListTarget,
  b: EntityListTarget,
): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  switch (a.kind) {
    case "characterEntities":
      return b.kind === "characterEntities" && a.characterId === b.characterId;
    case "area":
      return b.kind === "area" && a.who === b.who && a.area === b.area;
    case "collection":
      return b.kind === "collection" && a.who === b.who && a.area === b.area;
  }
}

export function getEntityListLimit(
  state: Pick<GameState, "config">,
  target: EntityListTarget,
): number | undefined {
  if (target.kind === "characterEntities") {
    return undefined;
  }
  if (target.kind === "collection") {
    return target.area === "pile"
      ? state.config.maxPileCount
      : state.config.maxHandsCount;
  }
  switch (target.area) {
    case "supports":
      return state.config.maxSupportsCount;
    case "summons":
      return state.config.maxSummonsCount;
    case "combatStatuses":
      return undefined;
  }
}

export function getEntityList(
  state: GameState,
  target: EntityListTarget,
): readonly EntityState[] | null {
  switch (target.kind) {
    case "characterEntities":
      return getCharacter(state, target.characterId)?.entities ?? null;
    case "area":
    case "collection":
      return state.players[target.who][target.area];
  }
}

export function walkEntityTree(
  entity: EntityState,
): (EntityState | AttachmentState)[] {
  return [entity, ...entity.attachments];
}

function walkRemovedState(item: AnyState): AnyState[] {
  if (item[StateSymbol] === "character") {
    return [item, ...item.entities.flatMap(walkEntityTree)];
  }
  if (item[StateSymbol] === "entity") {
    return walkEntityTree(item);
  }
  return [item];
}

export function walkGameStates(
  state: GameState,
  options?: { readonly includeRemoved?: boolean },
): AnyState[] {
  return state.players.flatMap((player) => [
    ...player.characters
      .filter((ch): ch is CharacterState => Boolean(ch))
      .flatMap((ch) => [ch, ...ch.entities.flatMap(walkEntityTree)]),
    ...[
      ...player.combatStatuses,
      ...player.summons,
      ...player.supports,
      ...player.hands,
      ...player.pile,
    ].flatMap(walkEntityTree),
    ...(options?.includeRemoved
      ? player.removedEntities.flatMap(walkRemovedState)
      : []),
  ]);
}

export function findEntityById(
  state: GameState,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): AnyState | null {
  return (
    walkGameStates(state, {
      includeRemoved: options?.includeRemoved ?? false,
    }).find((item) => item.id === id) ?? null
  );
}

export function getCharacter(
  state: MutableDraft<GameState>,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): MutableDraft<CharacterState> | null;
export function getCharacter(
  state: GameState,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): CharacterState | null;
export function getCharacter(
  state: GameState,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): CharacterState | null {
  const target = findEntityById(state, id, options);
  return target && target[StateSymbol] === "character" ? target : null;
}

export function getEntity(
  state: MutableDraft<GameState>,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): MutableDraft<EntityState> | null;
export function getEntity(
  state: GameState,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): EntityState | null;
export function getEntity(
  state: GameState,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): EntityState | null {
  const target = findEntityById(state, id, options);
  return target && target[StateSymbol] === "entity" ? target : null;
}

export function getAttachment(
  state: MutableDraft<GameState>,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): MutableDraft<AttachmentState> | null;
export function getAttachment(
  state: GameState,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): AttachmentState | null;
export function getAttachment(
  state: GameState,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): AttachmentState | null {
  const target = findEntityById(state, id, options);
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

export function getExtraCharacterVariables(
  character: CharacterState,
): [string, number | undefined][] {
  const specialVar = character.definition.specialEnergy?.variableName;
  return Object.entries(character.variables).filter(
    ([key]) => !CORE_CHARACTER_VARIABLE_KEYS.has(key) && key !== specialVar,
  );
}

export function getEntityCounterValue(entity: EntityState): number | undefined {
  const varName = entity.definition.visibleVarName;
  return varName ? entity.variables[varName] : undefined;
}

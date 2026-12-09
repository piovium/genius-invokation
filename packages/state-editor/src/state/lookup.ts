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
  CoreCharacterVariableKey,
  EntityListTarget,
  LoosePlayerState,
  PlayerIndex,
} from "./types";

const CORE_CHARACTER_VARIABLE_MAP = {
  health: true,
  energy: true,
  maxHealth: true,
  maxEnergy: true,
  aura: true,
  alive: true,
} as const satisfies Record<CoreCharacterVariableKey, true>;

const CORE_CHARACTER_VARIABLE_KEYS = new Set<string>(
  Object.keys(CORE_CHARACTER_VARIABLE_MAP),
);

export function getPlayer(
  state: GameState,
  who: PlayerIndex,
): LoosePlayerState {
  return state.players[who];
}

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
  switch (target.kind) {
    case "characterEntities":
      return undefined;
    case "area": {
      switch (target.area) {
        case "supports":
          return state.config.maxSupportsCount;
        case "summons":
          return state.config.maxSummonsCount;
        case "combatStatuses":
          return undefined;
      }
      return undefined;
    }
    case "collection":
      return target.area === "pile"
        ? state.config.maxPileCount
        : state.config.maxHandsCount;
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
      return state.players[target.who][target.area];
    case "collection":
      return state.players[target.who][target.area];
  }
}

export function* walkEntityTree(
  entity: EntityState,
): Generator<EntityState | AttachmentState> {
  yield entity;
  yield* entity.attachments;
}

export function isCharacterState(state: AnyState): state is CharacterState {
  if (state[StateSymbol] === "character") {
    return true;
  }
  return !state[StateSymbol] && "entities" in state;
}

export function isEntityState(state: AnyState): state is EntityState {
  if (state[StateSymbol] === "entity") {
    return true;
  }
  return !state[StateSymbol] && !("entities" in state) && "attachments" in state;
}

export function isAttachmentState(state: AnyState): state is AttachmentState {
  return !isCharacterState(state) && !isEntityState(state);
}

function* walkRemovedState(item: AnyState): Generator<AnyState> {
  if (isCharacterState(item)) {
    yield item;
    for (const entity of item.entities) {
      yield* walkEntityTree(entity);
    }
    return;
  }
  if (isEntityState(item)) {
    yield* walkEntityTree(item);
    return;
  }
  yield item;
}

export function* walkGameStates(
  state: GameState,
  options?: { readonly includeRemoved?: boolean },
): Generator<AnyState> {
  for (const player of state.players) {
    for (const character of player.characters) {
      if (!character) {
        continue;
      }
      yield character;
      for (const entity of character.entities) {
        yield* walkEntityTree(entity);
      }
    }
    for (const area of [
      player.combatStatuses,
      player.summons,
      player.supports,
      player.hands,
      player.pile,
    ]) {
      for (const entity of area) {
        yield* walkEntityTree(entity);
      }
    }
    if (options?.includeRemoved) {
      for (const removed of player.removedEntities) {
        yield* walkRemovedState(removed);
      }
    }
  }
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
  state: Draft<GameState>,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): Draft<CharacterState> | null;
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
  return target && isCharacterState(target) ? target : null;
}

export function getEntity(
  state: Draft<GameState>,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): Draft<EntityState> | null;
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
  return target && isEntityState(target) ? target : null;
}

export function getAttachment(
  state: Draft<GameState>,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): Draft<AttachmentState> | null;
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
  return target && isAttachmentState(target) ? target : null;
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

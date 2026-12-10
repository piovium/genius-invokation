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
  PlungingStatus,
  StateSymbol,
  getVersionBehavior,
  mergeGameConfigWithDefault,
  type AttachmentDefinition,
  type AttachmentState,
  type CharacterDefinition,
  type CharacterState,
  type CharacterVariables,
  type EntityDefinition,
  type EntityState,
  type ExtensionState,
  type GameData,
  type GameState,
  type PlayerState,
  type Variables,
} from "@gi-tcg/core";
import getData from "@gi-tcg/data";
import { walkGameStates } from "./lookup";
import { sortImportedCards } from "./rules";
import type { PlayerIndex } from "./types";

const DEFAULT_CHARACTER_DEFINITION_IDS: readonly number[] = [1301, 1103, 1501];
const INITIAL_ID_ITERATOR = -500000;

function buildInitialVariables(
  varConfigs: Record<string, { readonly initialValue: number }>,
): Variables {
  return Object.fromEntries(
    Object.entries(varConfigs).map(([key, config]) => [
      key,
      config.initialValue,
    ]),
  );
}

function buildCharacterVariables(
  varConfigs: CharacterDefinition["varConfigs"],
): CharacterVariables {
  return {
    ...buildInitialVariables(varConfigs),
    health: varConfigs.health.initialValue,
    energy: varConfigs.energy.initialValue,
    maxHealth: varConfigs.maxHealth.initialValue,
    maxEnergy: varConfigs.maxEnergy.initialValue,
    aura: varConfigs.aura.initialValue,
    alive: varConfigs.alive.initialValue,
  };
}

export function createCharacterState(
  definition: CharacterDefinition,
  id: number,
): CharacterState {
  return {
    [StateSymbol]: "character",
    id,
    definition,
    entities: [],
    variables: buildCharacterVariables(definition.varConfigs),
  };
}

export function createEntityState(
  definition: EntityDefinition,
  id: number,
): EntityState {
  return {
    [StateSymbol]: "entity",
    id,
    definition,
    variables: buildInitialVariables(definition.varConfigs),
    attachments: [],
  };
}

export function createAttachmentState(
  definition: AttachmentDefinition,
  id: number,
): AttachmentState {
  return {
    [StateSymbol]: "attachment",
    id,
    definition,
    variables: buildInitialVariables(definition.varConfigs),
  };
}

function buildDefaultPlayerState(
  who: PlayerIndex,
  data: GameData,
): PlayerState {
  const definitions = DEFAULT_CHARACTER_DEFINITION_IDS.map((id) => {
    const definition = data.characters.get(id);
    if (!definition) {
      throw new Error(`Unknown default character id ${id}`);
    }
    return definition;
  });
  const characters = definitions.map((definition, index) =>
    createCharacterState(definition, INITIAL_ID_ITERATOR + 1 + who * 3 + index),
  );
  return {
    [StateSymbol]: "player",
    who,
    initialPile: [],
    pile: [],
    activeCharacterId: characters[0].id,
    hands: [],
    characters,
    combatStatuses: [],
    supports: [],
    summons: [],
    dice: [],
    declaredEnd: false,
    hasDefeated: false,
    canCharged: false,
    plungingStatus: PlungingStatus.NONE,
    legendUsed: false,
    skipNextTurn: false,
    defeatedSwitching: false,
    roundSkillLog: new Map(),
    phaseDamageLog: [],
    phaseReactionLog: [],
    removedEntities: [],
  };
}

export function createDefaultGameState(): GameState {
  const data = getData(CURRENT_VERSION);
  const randomSeed = 0;
  const config = mergeGameConfigWithDefault({ randomSeed });
  const extensions: ExtensionState[] = Array.from(data.extensions.values()).map(
    (definition) => ({
      [StateSymbol]: "extension",
      definition,
      state: definition.initialState,
    }),
  );
  return {
    [StateSymbol]: "game",
    data,
    config,
    versionBehavior: getVersionBehavior(CURRENT_VERSION),
    iterators: { random: randomSeed, id: INITIAL_ID_ITERATOR },
    phase: "action",
    prevPhase: null,
    roundNumber: 1,
    currentTurn: 0,
    winner: null,
    players: [
      buildDefaultPlayerState(0, data),
      buildDefaultPlayerState(1, data),
    ],
    extensions,
  };
}

/** Allocate the next unique runtime entity ID from the game draft without colliding with existing IDs. */
export function allocateId(draft: { iterators: { id: number } }): number {
  let usedIds: Set<number> | null = null;
  if ("players" in draft && Array.isArray(draft.players)) {
    usedIds = new Set(
      walkGameStates(draft as GameState, { includeRemoved: true }).map(
        (item) => item.id,
      ),
    );
  }
  while (usedIds?.has(draft.iterators.id)) {
    draft.iterators.id -= 1;
  }
  const id = draft.iterators.id;
  draft.iterators.id -= 1;
  return id;
}

export function buildImportedCharacterStates(
  draft: { readonly data: GameData; iterators: { id: number } },
  characterIds: readonly number[],
): CharacterState[] {
  return characterIds.map((id) => {
    const definition = draft.data.characters.get(id);
    if (!definition) {
      throw new Error(`Unknown character definition ${id}`);
    }
    return createCharacterState(definition, allocateId(draft));
  });
}

export function buildImportedPileDefinitions(
  data: GameData,
  cardIds: readonly number[],
): EntityDefinition[] {
  const definitions = cardIds.map((id) => {
    const definition = data.entities.get(id);
    if (!definition) {
      throw new Error(`Unknown entity definition ${id}`);
    }
    return definition;
  });
  return sortImportedCards(definitions);
}

export function buildImportedPileStates(
  draft: { readonly data: GameData; iterators: { id: number } },
  cardIds: readonly number[],
): EntityState[] {
  return buildImportedPileDefinitions(draft.data, cardIds).map((definition) =>
    createEntityState(definition, allocateId(draft)),
  );
}

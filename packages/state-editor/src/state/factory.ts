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
  type AnyState,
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
import type { Draft } from "immer";
import type { ExpressiveJSONSchema } from "ya-json-schema-types";
import { resolveAnyStateKind } from "./lookup";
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

export function createCharacterState(
  definition: CharacterDefinition,
  id: number,
): Draft<CharacterState> {
  return {
    [StateSymbol]: "character",
    id,
    definition: definition as Draft<CharacterDefinition>,
    entities: [],
    variables: buildInitialVariables(
      definition.varConfigs,
    ) as CharacterVariables,
  };
}

export function createEntityState(
  definition: EntityDefinition,
  id: number,
): Draft<EntityState> {
  return {
    [StateSymbol]: "entity",
    id,
    definition: definition as Draft<EntityDefinition>,
    variables: buildInitialVariables(definition.varConfigs),
    attachments: [],
  };
}

export function createAttachmentState(
  definition: AttachmentDefinition,
  id: number,
): Draft<AttachmentState> {
  return {
    [StateSymbol]: "attachment",
    id,
    definition: definition as Draft<AttachmentDefinition>,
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

function cloneAttachmentState(attachment: AttachmentState): AttachmentState {
  return {
    [StateSymbol]: "attachment",
    id: attachment.id,
    definition: attachment.definition,
    variables: { ...attachment.variables },
  };
}

function cloneEntityState(entity: EntityState): EntityState {
  return {
    [StateSymbol]: "entity",
    id: entity.id,
    definition: entity.definition,
    variables: { ...entity.variables },
    attachments: entity.attachments.map(cloneAttachmentState),
  };
}

function cloneCharacterState(character: CharacterState): CharacterState {
  return {
    [StateSymbol]: "character",
    id: character.id,
    definition: character.definition,
    entities: character.entities.map(cloneEntityState),
    variables: { ...character.variables },
  };
}

function cloneAnyState(state: AnyState): AnyState {
  switch (resolveAnyStateKind(state)) {
    case "character":
      return cloneCharacterState(state as CharacterState);
    case "entity":
      return cloneEntityState(state as EntityState);
    case "attachment":
      return cloneAttachmentState(state as AttachmentState);
  }
}

function clonePlayerState(player: PlayerState): PlayerState {
  return {
    [StateSymbol]: "player",
    who: player.who,
    initialPile: [...player.initialPile],
    pile: player.pile.map(cloneEntityState),
    activeCharacterId: player.activeCharacterId,
    hands: player.hands.map(cloneEntityState),
    characters: player.characters.map(cloneCharacterState),
    combatStatuses: player.combatStatuses.map(cloneEntityState),
    supports: player.supports.map(cloneEntityState),
    summons: player.summons.map(cloneEntityState),
    dice: [...player.dice],
    declaredEnd: player.declaredEnd,
    hasDefeated: player.hasDefeated,
    canCharged: player.canCharged,
    plungingStatus: player.plungingStatus,
    legendUsed: player.legendUsed,
    skipNextTurn: player.skipNextTurn,
    defeatedSwitching: player.defeatedSwitching,
    roundSkillLog: new Map(
      Array.from(player.roundSkillLog.entries()).map(([charId, skillIds]) => [
        charId,
        [...skillIds],
      ]),
    ),
    phaseDamageLog: [...player.phaseDamageLog],
    phaseReactionLog: [...player.phaseReactionLog],
    removedEntities: player.removedEntities.map(cloneAnyState),
  };
}

export function cloneGameState(state: GameState): GameState {
  return {
    [StateSymbol]: "game",
    data: state.data,
    config: { ...state.config },
    versionBehavior: state.versionBehavior,
    iterators: { ...state.iterators },
    phase: state.phase,
    prevPhase: state.prevPhase,
    roundNumber: state.roundNumber,
    currentTurn: state.currentTurn,
    winner: state.winner,
    players: [
      clonePlayerState(state.players[0]),
      clonePlayerState(state.players[1]),
    ],
    extensions: state.extensions.map((ext) => ({
      [StateSymbol]: "extension",
      definition: ext.definition,
      state: structuredClone(ext.state),
    })),
  };
}

export function allocateId(draft: Draft<GameState>): number {
  const id = draft.iterators.id;
  draft.iterators.id -= 1;
  return id;
}

export function createSchemaDefault(schema: ExpressiveJSONSchema): unknown {
  if (!schema || typeof schema !== "object") {
    return null;
  }
  if (schema.type === "object") {
    const properties = schema.properties as Record<string, unknown> | undefined;
    if (!properties) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(properties).map(([key, childSchema]) => [
        key,
        createSchemaDefault(childSchema as ExpressiveJSONSchema),
      ]),
    );
  }
  if (schema.type === "array") {
    if (Array.isArray(schema.prefixItems)) {
      return schema.prefixItems.map((item: ExpressiveJSONSchema) =>
        createSchemaDefault(item),
      );
    }
    return [];
  }
  if (schema.type === "number") {
    return 0;
  }
  if (schema.type === "boolean") {
    return false;
  }
  return null;
}

export function buildImportedCharacterStates(
  draft: Draft<GameState>,
  characterIds: readonly number[],
): Draft<CharacterState>[] {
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
  draft: Draft<GameState>,
  cardIds: readonly number[],
): Draft<EntityState>[] {
  return buildImportedPileDefinitions(draft.data, cardIds).map((definition) =>
    createEntityState(definition, allocateId(draft)),
  );
}

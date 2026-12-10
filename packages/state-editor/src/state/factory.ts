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
  Game,
  StateSymbol,
  type AnyState,
  type AttachmentDefinition,
  type AttachmentState,
  type CharacterDefinition,
  type CharacterState,
  type CharacterVariables,
  type EntityDefinition,
  type EntityState,
  type GameState,
  type PlayerState,
  type Variables,
} from "@gi-tcg/core";
import getData from "@gi-tcg/data";

const DEFAULT_CHARACTER_DEFINITION_IDS = [1301, 1103, 1501];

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

function clonePlainValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(clonePlainValue);
  }
  if (typeof value === "object" && value !== null) {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, clonePlainValue(item)]),
      );
    }
  }
  return value;
}

export function cloneEntityState(
  entity: EntityState,
  allocateId?: () => number,
): EntityState {
  return {
    [StateSymbol]: "entity",
    id: allocateId ? allocateId() : entity.id,
    definition: entity.definition,
    variables: { ...entity.variables },
    attachments: entity.attachments.map((attachment) => ({
      [StateSymbol]: "attachment",
      id: allocateId ? allocateId() : attachment.id,
      definition: attachment.definition,
      variables: { ...attachment.variables },
    })),
  };
}

function cloneCharacterState(character: CharacterState): CharacterState {
  return {
    [StateSymbol]: "character",
    id: character.id,
    definition: character.definition,
    entities: character.entities.map((entity) => cloneEntityState(entity)),
    variables: { ...character.variables },
  };
}

function cloneRemovedState(item: AnyState): AnyState {
  if (item[StateSymbol] === "character") {
    return cloneCharacterState(item);
  }
  if (item[StateSymbol] === "entity") {
    return cloneEntityState(item);
  }
  return {
    [StateSymbol]: "attachment",
    id: item.id,
    definition: item.definition,
    variables: { ...item.variables },
  };
}

function clonePlayerState(player: PlayerState): PlayerState {
  return {
    [StateSymbol]: "player",
    who: player.who,
    initialPile: [...player.initialPile],
    pile: player.pile.map((entity) => cloneEntityState(entity)),
    activeCharacterId: player.activeCharacterId,
    hands: player.hands.map((entity) => cloneEntityState(entity)),
    characters: player.characters.map((ch) =>
      ch ? cloneCharacterState(ch) : (null as unknown as CharacterState),
    ),
    combatStatuses: player.combatStatuses.map((entity) =>
      cloneEntityState(entity),
    ),
    supports: player.supports.map((entity) => cloneEntityState(entity)),
    summons: player.summons.map((entity) => cloneEntityState(entity)),
    dice: [...player.dice],
    declaredEnd: player.declaredEnd,
    hasDefeated: player.hasDefeated,
    canCharged: player.canCharged,
    plungingStatus: player.plungingStatus,
    legendUsed: player.legendUsed,
    skipNextTurn: player.skipNextTurn,
    defeatedSwitching: player.defeatedSwitching,
    roundSkillLog: new Map(
      Array.from(player.roundSkillLog.entries(), ([key, skills]) => [
        key,
        [...skills],
      ]),
    ),
    phaseDamageLog: [...player.phaseDamageLog],
    phaseReactionLog: [...player.phaseReactionLog],
    removedEntities: player.removedEntities.map(cloneRemovedState),
  };
}

/** Clone mutable state containers while preserving `[StateSymbol]`, `data`, and definition refs. */
export function cloneGameState(state: GameState): GameState {
  return {
    [StateSymbol]: "game",
    data: state.data,
    config: { ...state.config },
    versionBehavior: { ...state.versionBehavior },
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
      state: clonePlainValue(ext.state),
    })),
  };
}

/** Normalize an initial `initHands`/`initActives` state into an editable `action` state. */
export function normalizeEditableInitialState(state: GameState): GameState {
  const cloned = cloneGameState(state);
  const isInitialPhase =
    cloned.phase === "initHands" || cloned.phase === "initActives";
  const phase = isInitialPhase ? "action" : cloned.phase;
  const prevPhase = isInitialPhase ? "roll" : cloned.prevPhase;
  const roundNumber = cloned.roundNumber <= 0 ? 1 : cloned.roundNumber;
  const players: [PlayerState, PlayerState] = [
    normalizePlayerActiveCharacter(cloned.players[0]),
    normalizePlayerActiveCharacter(cloned.players[1]),
  ];
  return {
    ...cloned,
    phase,
    prevPhase,
    roundNumber,
    players,
  };
}

function normalizePlayerActiveCharacter(player: PlayerState): PlayerState {
  const hasValidActive = player.characters.some(
    (ch) => ch && ch.id === player.activeCharacterId && ch.variables.alive !== 0,
  );
  if (hasValidActive) {
    return player;
  }
  const fallback =
    player.characters.find((ch) => ch && ch.variables.alive !== 0) ??
    player.characters.find((ch) => Boolean(ch));
  return fallback ? { ...player, activeCharacterId: fallback.id } : player;
}

export function createDefaultGameState(): GameState {
  const initial = Game.createInitialState({
    decks: [
      { characters: DEFAULT_CHARACTER_DEFINITION_IDS, cards: [] },
      { characters: DEFAULT_CHARACTER_DEFINITION_IDS, cards: [] },
    ],
    data: getData(CURRENT_VERSION),
    randomSeed: 0,
  });
  return normalizeEditableInitialState(initial);
}

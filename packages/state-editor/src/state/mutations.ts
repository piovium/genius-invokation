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
  PlungingStatus,
  type AttachmentDefinition,
  type AttachmentState,
  type CharacterDefinition,
  type CharacterState,
  type EntityDefinition,
  type EntityState,
  type GameState,
  type PlayerState,
} from "@gi-tcg/core";
import { Aura } from "@gi-tcg/typings";
import { DICE_OPTIONS, type EditableDiceType } from "./constants";
import {
  cloneEntityState,
  createAttachmentState,
  createCharacterState,
  createEntityState,
} from "./factory";
import {
  getCharacter,
  getCharacterEnergy,
  getEntity,
  getEntityListLimit,
  isSameEntityListTarget,
  walkGameStates,
} from "./lookup";
import {
  canEquipToCharacter,
  filterValidCharacterEntities,
  findExistingCategoryConflict,
  sortDiceList,
  sortImportedCards,
} from "./rules";
import { isRecord, parseEditableSchema, type EditableSchema } from "./schema";
import type {
  EntityListTarget,
  MutableDraft,
  ParsedDeckCode,
  PlayerIndex,
} from "./types";

function resolveEntityList(
  draft: MutableDraft<GameState>,
  target: EntityListTarget,
): {
  readonly list: MutableDraft<EntityState>[];
  readonly limit?: number;
} | null {
  if (target.kind === "characterEntities") {
    const character = getCharacter(draft, target.characterId);
    return character ? { list: character.entities } : null;
  }
  return {
    list: draft.players[target.who][target.area],
    limit: getEntityListLimit(draft, target),
  };
}

function swapExtensionPairsBySchema(
  schema: EditableSchema,
  value: unknown,
): unknown {
  if (schema.kind === "tuple") {
    if (Array.isArray(value) && schema.items.length === 2 && value.length === 2) {
      return [
        swapExtensionPairsBySchema(schema.items[1], value[1]),
        swapExtensionPairsBySchema(schema.items[0], value[0]),
      ];
    }
    return value;
  }
  if (schema.kind === "object" && isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => {
        const childSchema = schema.properties.get(key);
        return [
          key,
          childSchema ? swapExtensionPairsBySchema(childSchema, child) : child,
        ];
      }),
    );
  }
  return value;
}

/** Allocate a fresh unique ID strictly below all existing state IDs (including removed entities). */
export function allocateNextId(draft: MutableDraft<GameState>): number {
  const minExisting = walkGameStates(draft, { includeRemoved: true }).reduce(
    (min, item) => Math.min(min, item.id),
    0,
  );
  const nextId = Math.min(draft.iterators.id, minExisting - 1);
  draft.iterators.id = nextId - 1;
  return nextId;
}

export function replaceCharacter(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  characterIndex: number,
  definition: CharacterDefinition,
): void {
  if (characterIndex < 0 || characterIndex >= 3) {
    return;
  }
  const player = draft.players[who];
  const existing = player.characters[characterIndex];
  const hadActive = player.characters.some(
    (character) => character?.id === player.activeCharacterId,
  );
  const validEntities = filterValidCharacterEntities(
    existing?.entities ?? [],
    definition,
  );
  const nextCharacter = createCharacterState(definition, allocateNextId(draft));
  player.characters[characterIndex] = {
    ...nextCharacter,
    entities: validEntities,
  } as MutableDraft<CharacterState>;
  if (!hadActive || existing?.id === player.activeCharacterId) {
    player.activeCharacterId = nextCharacter.id;
  }
}

/**
 * Replace `player.roundSkillLog` with a fresh Map instance so Solid 2.0 store
 * tracks key/value changes without needing deep Map-mutation hacks.
 */
export function updateRoundSkillLog(
  player: MutableDraft<PlayerState>,
  mutator: (next: Map<number, number[]>) => void,
): void {
  const next = new Map(player.roundSkillLog);
  mutator(next);
  player.roundSkillLog = next;
}

export function transformCharacterDefinition(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  characterIndex: number,
  definition: CharacterDefinition,
): void {
  const player = draft.players[who];
  const character = player.characters[characterIndex];
  if (!character) {
    return;
  }
  const previousDefId = character.definition.id;
  character.definition = definition as MutableDraft<CharacterDefinition>;
  Object.entries(definition.varConfigs).forEach(([key, config]) => {
    if (!(key in character.variables)) {
      character.variables[key] = config.initialValue;
    }
  });
  if (previousDefId !== definition.id && player.roundSkillLog.has(previousDefId)) {
    updateRoundSkillLog(player, (next) => {
      const previousSkills = next.get(previousDefId) ?? [];
      next.delete(previousDefId);
      const existing = next.get(definition.id) ?? [];
      next.set(definition.id, [...existing, ...previousSkills]);
    });
  }
}

export function swapCharacters(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  fromIndex: number,
  toIndex: number,
): boolean {
  const characters = draft.players[who].characters as (CharacterState | null)[];
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= 3 ||
    toIndex >= 3 ||
    !characters[fromIndex]
  ) {
    return false;
  }
  const requiredLength = Math.max(fromIndex, toIndex) + 1;
  if (characters.length < requiredLength) {
    characters.push(
      ...Array.from(
        { length: requiredLength - characters.length },
        () => null,
      ),
    );
  }
  const temp = characters[fromIndex];
  characters[fromIndex] = characters[toIndex];
  characters[toIndex] = temp;
  return true;
}

export function removeCharacter(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  characterIndex: number,
): boolean {
  const player = draft.players[who];
  const existing = player.characters[characterIndex];
  if (!existing) {
    return false;
  }
  (player.characters as (CharacterState | null)[])[characterIndex] = null;
  if (player.activeCharacterId === existing.id) {
    const nextActive =
      player.characters.find((ch) => ch && ch.variables.alive !== 0) ??
      player.characters.find((ch) => Boolean(ch));
    player.activeCharacterId = nextActive ? nextActive.id : 0;
  }
  return true;
}

export function defeatCharacter(
  draft: MutableDraft<GameState>,
  characterId: number,
): boolean {
  const target = getCharacter(draft, characterId);
  if (!target) {
    return false;
  }
  target.variables.health = 0;
  const energyKey = target.definition.specialEnergy?.variableName ?? "energy";
  target.variables[energyKey] = 0;
  target.variables.aura = Aura.None;
  target.variables.alive = 0;
  target.entities = [];
  draft.players.forEach((player) => {
    if (player.activeCharacterId === characterId) {
      const survivor = player.characters.find(
        (ch) => ch && ch.id !== characterId && ch.variables.alive !== 0,
      );
      if (survivor) {
        player.activeCharacterId = survivor.id;
      }
    }
  });
  return true;
}

export function reviveCharacter(
  draft: MutableDraft<GameState>,
  characterId: number,
): boolean {
  const target = getCharacter(draft, characterId);
  if (!target || target.variables.alive !== 0) {
    return false;
  }
  target.variables.health = Math.max(1, target.variables.health);
  target.variables.alive = 1;
  draft.players.forEach((player) => {
    if (!player.characters.some((ch) => ch?.id === target.id)) {
      return;
    }
    const activeChar = player.characters.find(
      (ch) => ch?.id === player.activeCharacterId,
    );
    if (!activeChar || activeChar.variables.alive === 0) {
      player.activeCharacterId = target.id;
    }
  });
  return true;
}

export function addEntity(
  draft: MutableDraft<GameState>,
  target: EntityListTarget,
  definition: EntityDefinition,
  position: "start" | "end" = "end",
): EntityState | null {
  const resolved = resolveEntityList(draft, target);
  if (
    !resolved ||
    (typeof resolved.limit === "number" &&
      resolved.list.length >= resolved.limit)
  ) {
    return null;
  }
  const nextEntity = createEntityState(
    definition,
    allocateNextId(draft),
  ) as MutableDraft<EntityState>;
  if (position === "start") {
    resolved.list.unshift(nextEntity);
  } else {
    resolved.list.push(nextEntity);
  }
  return nextEntity;
}

export function cloneEntity(
  draft: MutableDraft<GameState>,
  target: EntityListTarget,
  index: number,
): EntityState | null {
  const resolved = resolveEntityList(draft, target);
  if (
    !resolved ||
    index < 0 ||
    index >= resolved.list.length ||
    (typeof resolved.limit === "number" &&
      resolved.list.length >= resolved.limit)
  ) {
    return null;
  }
  const cloned = cloneEntityState(resolved.list[index], () =>
    allocateNextId(draft),
  ) as MutableDraft<EntityState>;
  resolved.list.splice(index + 1, 0, cloned);
  return cloned;
}

export function removeEntity(
  draft: MutableDraft<GameState>,
  target: EntityListTarget,
  index: number,
): boolean {
  const resolved = resolveEntityList(draft, target);
  if (resolved && index >= 0 && index < resolved.list.length) {
    resolved.list.splice(index, 1);
    return true;
  }
  return false;
}

export function moveEntity(
  draft: MutableDraft<GameState>,
  from: EntityListTarget,
  fromIndex: number,
  to: EntityListTarget,
  toIndex?: number,
): boolean {
  const source = resolveEntityList(draft, from);
  if (!source || fromIndex < 0 || fromIndex >= source.list.length) {
    return false;
  }
  if (isSameEntityListTarget(from, to)) {
    const targetIndex = Math.max(
      0,
      Math.min(source.list.length - 1, toIndex ?? fromIndex),
    );
    if (targetIndex === fromIndex) {
      return false;
    }
    const [moved] = source.list.splice(fromIndex, 1);
    source.list.splice(targetIndex, 0, moved);
    return true;
  }
  const dest = resolveEntityList(draft, to);
  if (
    !dest ||
    (typeof dest.limit === "number" && dest.list.length >= dest.limit)
  ) {
    return false;
  }
  const [moved] = source.list.splice(fromIndex, 1);
  if (typeof toIndex === "number") {
    const insertAt = Math.max(0, Math.min(dest.list.length, toIndex));
    dest.list.splice(insertAt, 0, moved);
  } else {
    dest.list.push(moved);
  }
  return true;
}

export function equipEntityToCharacter(
  draft: MutableDraft<GameState>,
  from: EntityListTarget,
  fromIndex: number,
  who: PlayerIndex,
  characterIndex: number,
  replaceExisting: boolean,
): boolean {
  const source = resolveEntityList(draft, from);
  const destination = draft.players[who].characters[characterIndex];
  const item = source?.list[fromIndex];
  if (
    !source ||
    !destination ||
    !item ||
    !canEquipToCharacter(item, destination).ok
  ) {
    return false;
  }
  source.list.splice(fromIndex, 1);
  if (replaceExisting) {
    const conflict = findExistingCategoryConflict(
      destination.entities,
      item.definition,
    );
    if (conflict) {
      destination.entities.splice(conflict.index, 1);
    }
  }
  destination.entities.push(item);
  return true;
}

export function addAttachment(
  draft: MutableDraft<GameState>,
  entityId: number,
  definition: AttachmentDefinition,
): AttachmentState | null {
  const entity = getEntity(draft, entityId);
  if (!entity) {
    return null;
  }
  const attachment = createAttachmentState(
    definition,
    allocateNextId(draft),
  ) as MutableDraft<AttachmentState>;
  entity.attachments.push(attachment);
  return attachment;
}

export function removeAttachment(
  draft: MutableDraft<GameState>,
  entityId: number,
  index: number,
): void {
  const entity = getEntity(draft, entityId);
  if (entity && index >= 0 && index < entity.attachments.length) {
    entity.attachments.splice(index, 1);
  }
}

export function reorderAttachment(
  draft: MutableDraft<GameState>,
  entityId: number,
  fromIndex: number,
  toIndex: number,
): void {
  const entity = getEntity(draft, entityId);
  if (!entity || fromIndex < 0 || fromIndex >= entity.attachments.length) {
    return;
  }
  const targetIndex = Math.max(
    0,
    Math.min(entity.attachments.length - 1, toIndex),
  );
  if (targetIndex === fromIndex) {
    return;
  }
  const [moved] = entity.attachments.splice(fromIndex, 1);
  entity.attachments.splice(targetIndex, 0, moved);
}

export function setDiceCount(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  diceType: EditableDiceType,
  nextCount: number,
): void {
  const player = draft.players[who];
  const target = Math.max(0, Math.trunc(nextCount));
  const current = player.dice.filter((dice) => dice === diceType).length;

  if (target > current) {
    const space = Math.max(0, draft.config.maxDiceCount - player.dice.length);
    const actualAdd = Math.min(target - current, space);
    player.dice.push(...Array.from({ length: actualAdd }, () => diceType));
    return;
  }
  if (target < current) {
    const toRemove = current - target;
    const removed = { count: 0 };
    player.dice = player.dice.filter((dice) => {
      if (dice === diceType && removed.count < toRemove) {
        removed.count += 1;
        return false;
      }
      return true;
    });
  }
}

export function addDice(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  dice: readonly EditableDiceType[],
): void {
  const player = draft.players[who];
  const space = Math.max(0, draft.config.maxDiceCount - player.dice.length);
  if (space > 0) {
    player.dice.push(...dice.slice(0, space));
  }
}

export function setDicePreset(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  dice: readonly EditableDiceType[],
): void {
  draft.players[who].dice = dice.slice(0, Math.max(0, draft.config.maxDiceCount));
}

export function rollRandomDice(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  count = 8,
): void {
  const targetCount = Math.min(
    Math.max(0, Math.trunc(count)),
    Math.max(0, draft.config.maxDiceCount),
  );
  setDicePreset(
    draft,
    who,
    sortDiceList(
      Array.from(
        { length: targetCount },
        () => DICE_OPTIONS[Math.floor(Math.random() * DICE_OPTIONS.length)],
      ),
    ),
  );
}

export function importDeck(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  deck: ParsedDeckCode,
  options: {
    readonly importCharacters: boolean;
    readonly importInitialPile: boolean;
    readonly importPile: boolean;
  },
): void {
  const player = draft.players[who];
  if (options.importCharacters) {
    player.characters = deck.characters
      .map((id) => draft.data.characters.get(id))
      .filter((def): def is MutableDraft<CharacterDefinition> => Boolean(def))
      .map(
        (def) =>
          createCharacterState(def, allocateNextId(draft)) as MutableDraft<CharacterState>,
      );
    if (player.characters.length > 0) {
      player.activeCharacterId = player.characters[0].id;
    }
  }
  const cardDefs = sortImportedCards(
    deck.cards
      .map((id) => draft.data.entities.get(id))
      .filter((def): def is MutableDraft<EntityDefinition> => Boolean(def)),
  );
  if (options.importInitialPile) {
    player.initialPile = cardDefs;
  }
  if (options.importPile) {
    player.pile = cardDefs.map(
      (def) => createEntityState(def, allocateNextId(draft)) as MutableDraft<EntityState>,
    );
  }
}

export function syncPileFromInitialPile(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
): void {
  const player = draft.players[who];
  player.pile = player.initialPile.map(
    (def) => createEntityState(def, allocateNextId(draft)) as MutableDraft<EntityState>,
  );
}

export function syncInitialPileFromPile(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
): void {
  const player = draft.players[who];
  player.initialPile = player.pile.map((entity) => entity.definition);
}

export function prepareNewRound(draft: MutableDraft<GameState>): void {
  const maxRound = Math.max(1, draft.config.maxRoundsCount - 1);
  draft.roundNumber = Math.min(maxRound, draft.roundNumber + 1);
  draft.prevPhase = "end";
  draft.phase = "roll";
  draft.players.forEach((player) => {
    player.declaredEnd = false;
    player.hasDefeated = false;
    player.canCharged = false;
    player.plungingStatus = PlungingStatus.NONE;
    player.skipNextTurn = false;
    player.defeatedSwitching = false;
    player.roundSkillLog = new Map();
    player.phaseDamageLog = [];
    player.phaseReactionLog = [];
  });
}

export function swapPlayers(draft: MutableDraft<GameState>): void {
  const [p0, p1] = draft.players;
  p1.who = 0;
  p0.who = 1;
  draft.players = [p1, p0];
  draft.currentTurn = draft.currentTurn === 0 ? 1 : 0;
  draft.config.hostWho = draft.config.hostWho === 0 ? 1 : 0;
  draft.extensions.forEach((extension) => {
    extension.state = swapExtensionPairsBySchema(
      parseEditableSchema(extension.definition.schema),
      extension.state,
    );
  });
}

export function clearBattlefield(
  draft: MutableDraft<GameState>,
  who?: PlayerIndex,
): void {
  const targets: readonly PlayerIndex[] = typeof who === "number" ? [who] : [0, 1];
  targets.forEach((index) => {
    const player = draft.players[index];
    player.combatStatuses = [];
    player.supports = [];
    player.summons = [];
    player.characters.forEach((character) => {
      if (character) {
        character.entities = [];
      }
    });
  });
}

export function healAllCharacters(
  draft: MutableDraft<GameState>,
  who?: PlayerIndex,
): void {
  const targets: readonly PlayerIndex[] = typeof who === "number" ? [who] : [0, 1];
  targets.forEach((index) => {
    draft.players[index].characters.forEach((character) => {
      if (character && character.variables.alive !== 0) {
        character.variables.health = character.variables.maxHealth;
      }
    });
  });
}

export function fillAllEnergy(
  draft: MutableDraft<GameState>,
  who?: PlayerIndex,
): void {
  const targets: readonly PlayerIndex[] = typeof who === "number" ? [who] : [0, 1];
  targets.forEach((index) => {
    draft.players[index].characters.forEach((character) => {
      if (!character || character.variables.alive === 0) {
        return;
      }
      const info = getCharacterEnergy(character);
      if (info.max > 0) {
        character.variables[info.variableName] = info.max;
      }
    });
  });
}

export function drawTopCard(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  count = 1,
): void {
  const player = draft.players[who];
  const space = Math.max(0, draft.config.maxHandsCount - player.hands.length);
  const drawCount = Math.min(
    Math.max(0, Math.trunc(count)),
    player.pile.length,
    space,
  );
  if (drawCount > 0) {
    player.hands.push(...player.pile.splice(0, drawCount));
  }
}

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
  type CharacterDefinition,
  type EntityDefinition,
  type EntityState,
  type GameState,
  type InsufficientDiceBehavior,
} from "@gi-tcg/core";
import { Aura } from "@gi-tcg/typings";
import { castDraft, enableMapSet, produce, type Draft } from "immer";
import { DICE_OPTIONS, type EditableAura, type EditableDiceType } from "./constants";
import {
  allocateId,
  buildImportedCharacterStates,
  buildImportedPileStates,
  createAttachmentState,
  createCharacterState,
  createEntityState,
} from "./factory";
import {
  getAttachment,
  getCharacter,
  getCharacterEnergy,
  getEntity,
  getEntityListLimit,
  isSameEntityListTarget,
} from "./lookup";
import {
  canEquipToCharacter,
  createSeededRng,
  filterValidCharacterEntities,
  findExistingCategoryConflict,
  moveInArray,
  shuffleList,
  sortDiceList,
  sortImportedCards,
} from "./rules";
import { isRecord, parseEditableSchema, type EditableSchema } from "./schema";
import type {
  EditablePhase,
  EditablePlayerBooleanFlag,
  EntityListTarget,
  ParsedDeckCode,
  PlayerIndex,
} from "./types";

enableMapSet();

/** Atomic, undoable state transformation interpreted by {@link applyEditorCommand}. */
export type EditorCommand =
  | { readonly type: "setRandomSeed"; readonly seed: number }
  | { readonly type: "setPhase"; readonly phase: EditablePhase }
  | { readonly type: "setRoundNumber"; readonly roundNumber: number }
  | { readonly type: "setCurrentTurn"; readonly who: PlayerIndex }
  | {
      readonly type: "setInsufficientDiceBehavior";
      readonly behavior: InsufficientDiceBehavior;
    }
  | { readonly type: "setHostRelatedExecution"; readonly enabled: boolean }
  | { readonly type: "setHostWho"; readonly who: PlayerIndex }
  | {
      readonly type: "setExtensionState";
      readonly index: number;
      readonly nextState: unknown;
    }
  | {
      readonly type: "moveCharacter";
      readonly who: PlayerIndex;
      readonly index: number;
      readonly delta: number;
    }
  | {
      readonly type: "setActiveCharacter";
      readonly who: PlayerIndex;
      readonly characterId: number;
    }
  | { readonly type: "defeatCharacter"; readonly characterId: number }
  | { readonly type: "reviveCharacter"; readonly characterId: number }
  | {
      readonly type: "replaceCharacter";
      readonly who: PlayerIndex;
      readonly characterIndex: number;
      readonly definition: CharacterDefinition;
    }
  | {
      readonly type: "setCharacterEnergy";
      readonly characterId: number;
      readonly value: number;
    }
  | {
      readonly type: "setCharacterAura";
      readonly characterId: number;
      readonly aura: EditableAura;
    }
  | {
      readonly type: "addEntity";
      readonly target: EntityListTarget;
      readonly definition: EntityDefinition;
      readonly position?: "start" | "end";
    }
  | {
      readonly type: "replaceEntity";
      readonly target: EntityListTarget;
      readonly index: number;
      readonly definition: EntityDefinition;
    }
  | {
      readonly type: "moveEntity";
      readonly target: EntityListTarget;
      readonly index: number;
      readonly delta: number;
    }
  | {
      readonly type: "removeEntity";
      readonly target: EntityListTarget;
      readonly index: number;
    }
  | {
      readonly type: "transferEntity";
      readonly from: EntityListTarget;
      readonly to: EntityListTarget;
      readonly index: number;
    }
  | { readonly type: "clearEntities"; readonly target: EntityListTarget }
  | {
      readonly type: "shufflePile";
      readonly who: PlayerIndex;
      readonly seed?: number;
    }
  | {
      readonly type: "equipHandCardToCharacter";
      readonly who: PlayerIndex;
      readonly cardIndex: number;
      readonly characterId: number;
      readonly replaceExisting: boolean;
    }
  | {
      readonly type: "setStateVariable";
      readonly targetId: number;
      readonly key: string;
      readonly value: number;
    }
  | {
      readonly type: "addAttachment";
      readonly entityId: number;
      readonly definition: AttachmentDefinition;
    }
  | {
      readonly type: "replaceAttachment";
      readonly entityId: number;
      readonly index: number;
      readonly definition: AttachmentDefinition;
    }
  | {
      readonly type: "moveAttachment";
      readonly entityId: number;
      readonly index: number;
      readonly delta: number;
    }
  | {
      readonly type: "removeAttachment";
      readonly entityId: number;
      readonly index: number;
    }
  | {
      readonly type: "setDiceCount";
      readonly who: PlayerIndex;
      readonly diceType: EditableDiceType;
      readonly nextCount: number;
    }
  | {
      readonly type: "setDice";
      readonly who: PlayerIndex;
      readonly dice: readonly EditableDiceType[];
    }
  | {
      readonly type: "fillDiceType";
      readonly who: PlayerIndex;
      readonly diceType: EditableDiceType;
    }
  | { readonly type: "clearDice"; readonly who: PlayerIndex }
  | {
      readonly type: "setPlayerFlag";
      readonly who: PlayerIndex;
      readonly flag: "plungingStatus";
      readonly value: PlungingStatus;
    }
  | {
      readonly type: "setPlayerFlag";
      readonly who: PlayerIndex;
      readonly flag: EditablePlayerBooleanFlag;
      readonly value: boolean;
    }
  | {
      readonly type: "setRoundSkillRows";
      readonly who: PlayerIndex;
      readonly rows: readonly (readonly [number, number[]])[];
    }
  | {
      readonly type: "importDeck";
      readonly who: PlayerIndex;
      readonly deck: ParsedDeckCode;
      readonly options: {
        readonly importCharacters: boolean;
        readonly importInitialPile: boolean;
        readonly importPile: boolean;
      };
    }
  | { readonly type: "swapPlayers" }
  | { readonly type: "healAllCharacters"; readonly who?: PlayerIndex }
  | { readonly type: "fillAllEnergy"; readonly who?: PlayerIndex }
  | { readonly type: "prepareNewRound" }
  | {
      readonly type: "drawTopCard";
      readonly who: PlayerIndex;
      readonly count?: number;
    }
  | {
      readonly type: "rollRandomDice";
      readonly who: PlayerIndex;
      readonly count?: number;
      readonly seed?: number;
    };

export type DispatchEditorCommand = (command: EditorCommand) => void;

function resolveEntityList(
  draft: Draft<GameState>,
  target: EntityListTarget,
): {
  readonly list: Draft<EntityState>[];
  readonly setList: (next: Draft<EntityState>[]) => void;
  readonly limit?: number;
} | null {
  switch (target.kind) {
    case "characterEntities": {
      const character = getCharacter(draft, target.characterId);
      if (!character) {
        return null;
      }
      return {
        list: character.entities,
        setList: (next) => {
          character.entities = next;
        },
      };
    }
    case "area":
    case "collection": {
      const player = draft.players[target.who];
      return {
        list: player[target.area],
        setList: (next) => {
          player[target.area] = next;
        },
        limit: getEntityListLimit(draft, target),
      };
    }
  }
}

function swapExtensionPairsBySchema(
  schema: EditableSchema,
  value: unknown,
): unknown {
  switch (schema.kind) {
    case "tuple": {
      if (Array.isArray(value) && schema.items.length === 2 && value.length === 2) {
        return [
          swapExtensionPairsBySchema(schema.items[1], value[1]),
          swapExtensionPairsBySchema(schema.items[0], value[0]),
        ];
      }
      return value;
    }
    case "object": {
      if (!isRecord(value)) {
        return value;
      }
      let next: Record<string, unknown> | null = null;
      for (const [key, childSchema] of schema.properties.entries()) {
        const currentChild = value[key];
        const swappedChild = swapExtensionPairsBySchema(
          childSchema,
          currentChild,
        );
        if (!Object.is(swappedChild, currentChild)) {
          next ??= { ...value };
          next[key] = swappedChild;
        }
      }
      return next ?? value;
    }
    case "array":
    case "number":
    case "boolean":
    case "unsupported":
      return value;
  }
}

function applyDefeatCharacter(draft: Draft<GameState>, characterId: number) {
  const target = getCharacter(draft, characterId);
  if (!target) {
    return;
  }
  if (target.variables.health !== 0) {
    target.variables.health = 0;
  }
  const energyKey = target.definition.specialEnergy?.variableName ?? "energy";
  if (target.variables[energyKey] !== 0) {
    target.variables[energyKey] = 0;
  }
  if (target.variables.aura !== Aura.None) {
    target.variables.aura = Aura.None;
  }
  if (target.variables.alive !== 0) {
    target.variables.alive = 0;
  }
  if (target.entities.length > 0) {
    target.entities = [];
  }
  for (const player of draft.players) {
    if (player.activeCharacterId === characterId) {
      const survivor = player.characters.find(
        (ch) => ch && ch.id !== characterId && ch.variables.alive !== 0,
      );
      if (survivor) {
        player.activeCharacterId = survivor.id;
      }
    }
  }
}

function applyReplaceCharacter(
  draft: Draft<GameState>,
  who: PlayerIndex,
  characterIndex: number,
  definition: CharacterDefinition,
) {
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
  const nextCharacter = createCharacterState(definition, allocateId(draft));
  player.characters[characterIndex] = castDraft({
    ...nextCharacter,
    entities: validEntities,
  });

  if (!hadActive || existing?.id === player.activeCharacterId) {
    player.activeCharacterId = nextCharacter.id;
  }
}

function applyEquipHandCard(
  draft: Draft<GameState>,
  who: PlayerIndex,
  cardIndex: number,
  characterId: number,
  replaceExisting: boolean,
) {
  const player = draft.players[who];
  const destination = player.characters.find(
    (character) => character?.id === characterId,
  );
  const item = player.hands[cardIndex];
  if (
    !destination ||
    !item ||
    item.definition.type !== "equipment" ||
    !canEquipToCharacter(item, destination).ok
  ) {
    return;
  }
  player.hands.splice(cardIndex, 1);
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
}

function applySetDiceCount(
  draft: Draft<GameState>,
  who: PlayerIndex,
  diceType: EditableDiceType,
  nextCount: number,
) {
  const player = draft.players[who];
  const clampedTarget = Math.max(0, nextCount);
  const currentCount = player.dice.filter((dice) => dice === diceType).length;

  if (clampedTarget > currentCount) {
    const availableSpace = Math.max(
      0,
      draft.config.maxDiceCount - player.dice.length,
    );
    const actualAdd = Math.min(clampedTarget - currentCount, availableSpace);
    player.dice.push(
      ...Array.from({ length: actualAdd }, () => diceType),
    );
    return;
  }

  if (clampedTarget < currentCount) {
    let remainingToRemove = currentCount - clampedTarget;
    player.dice = player.dice.filter((dice) => {
      if (dice === diceType && remainingToRemove > 0) {
        remainingToRemove -= 1;
        return false;
      }
      return true;
    });
  }
}

/** Return a grouping key so rapid consecutive scalar edits merge into one undo step. */
export function getCommandCoalesceKey(command: EditorCommand): string | null {
  switch (command.type) {
    case "setRandomSeed":
      return "global:randomSeed";
    case "setRoundNumber":
      return "global:roundNumber";
    case "setCharacterEnergy":
      return `char:${command.characterId}:energy`;
    case "setStateVariable":
      return `var:${command.targetId}:${command.key}`;
    case "setDiceCount":
      return `dice:${command.who}:${command.diceType}`;
    case "setExtensionState":
      return `ext:${command.index}`;
    case "setPhase":
    case "setCurrentTurn":
    case "setInsufficientDiceBehavior":
    case "setHostRelatedExecution":
    case "setHostWho":
    case "moveCharacter":
    case "setActiveCharacter":
    case "defeatCharacter":
    case "reviveCharacter":
    case "replaceCharacter":
    case "setCharacterAura":
    case "addEntity":
    case "replaceEntity":
    case "moveEntity":
    case "removeEntity":
    case "transferEntity":
    case "clearEntities":
    case "shufflePile":
    case "equipHandCardToCharacter":
    case "addAttachment":
    case "replaceAttachment":
    case "moveAttachment":
    case "removeAttachment":
    case "setDice":
    case "fillDiceType":
    case "clearDice":
    case "setPlayerFlag":
    case "setRoundSkillRows":
    case "importDeck":
    case "swapPlayers":
    case "healAllCharacters":
    case "fillAllEnergy":
    case "prepareNewRound":
    case "drawTopCard":
    case "rollRandomDice":
      return null;
    default: {
      const unreachable: never = command;
      throw new Error(`Unknown editor command: ${JSON.stringify(unreachable)}`);
    }
  }
}

/** Apply a single {@link EditorCommand} directly onto an Immer {@link GameState} draft. */
export function applyEditorCommand(
  draft: Draft<GameState>,
  command: EditorCommand,
): void {
  switch (command.type) {
    case "setRandomSeed": {
      draft.config.randomSeed = command.seed;
      draft.iterators.random = command.seed;
      return;
    }
    case "setPhase": {
      draft.phase = command.phase;
      return;
    }
    case "setRoundNumber": {
      draft.roundNumber = command.roundNumber;
      return;
    }
    case "setCurrentTurn": {
      draft.currentTurn = command.who;
      return;
    }
    case "setInsufficientDiceBehavior": {
      draft.config.unexpectedInsufficientDice = command.behavior;
      return;
    }
    case "setHostRelatedExecution": {
      draft.config.hostRelatedExecution = command.enabled;
      return;
    }
    case "setHostWho": {
      draft.config.hostWho = command.who;
      return;
    }
    case "setExtensionState": {
      const extension = draft.extensions[command.index];
      if (extension && !Object.is(extension.state, command.nextState)) {
        extension.state = command.nextState;
      }
      return;
    }
    case "moveCharacter": {
      const player = draft.players[command.who];
      const next = moveInArray(
        player.characters,
        command.index,
        command.delta,
      );
      if (next !== player.characters) {
        player.characters = next;
      }
      return;
    }
    case "setActiveCharacter": {
      const player = draft.players[command.who];
      if (
        player.characters.some(
          (character) =>
            character?.id === command.characterId &&
            character.variables.alive !== 0,
        )
      ) {
        player.activeCharacterId = command.characterId;
      }
      return;
    }
    case "defeatCharacter": {
      applyDefeatCharacter(draft, command.characterId);
      return;
    }
    case "reviveCharacter": {
      const target = getCharacter(draft, command.characterId);
      if (target && target.variables.alive === 0) {
        target.variables.health = 1;
        target.variables.alive = 1;
        for (const player of draft.players) {
          const containsTarget = player.characters.some(
            (ch) => ch?.id === target.id,
          );
          if (!containsTarget) {
            continue;
          }
          const activeChar = player.characters.find(
            (ch) => ch?.id === player.activeCharacterId,
          );
          if (!activeChar || activeChar.variables.alive === 0) {
            player.activeCharacterId = target.id;
          }
        }
      }
      return;
    }
    case "replaceCharacter": {
      applyReplaceCharacter(
        draft,
        command.who,
        command.characterIndex,
        command.definition,
      );
      return;
    }
    case "setCharacterEnergy": {
      const target = getCharacter(draft, command.characterId);
      if (target) {
        const key = target.definition.specialEnergy?.variableName ?? "energy";
        if (!Object.is(target.variables[key], command.value)) {
          Object.assign(target.variables, { [key]: command.value });
        }
      }
      return;
    }
    case "setCharacterAura": {
      const target = getCharacter(draft, command.characterId);
      if (target) {
        target.variables.aura = command.aura;
      }
      return;
    }
    case "addEntity": {
      const resolved = resolveEntityList(draft, command.target);
      if (
        !resolved ||
        (typeof resolved.limit === "number" &&
          resolved.list.length >= resolved.limit)
      ) {
        return;
      }
      const nextEntity = castDraft(
        createEntityState(command.definition, allocateId(draft)),
      );
      if (command.position === "start") {
        resolved.list.unshift(nextEntity);
      } else {
        resolved.list.push(nextEntity);
      }
      return;
    }
    case "replaceEntity": {
      const resolved = resolveEntityList(draft, command.target);
      if (
        resolved &&
        command.index >= 0 &&
        command.index < resolved.list.length
      ) {
        resolved.list[command.index] = castDraft(
          createEntityState(command.definition, allocateId(draft)),
        );
      }
      return;
    }
    case "moveEntity": {
      const resolved = resolveEntityList(draft, command.target);
      if (resolved) {
        const next = moveInArray(resolved.list, command.index, command.delta);
        if (next !== resolved.list) {
          resolved.setList(next);
        }
      }
      return;
    }
    case "removeEntity": {
      const resolved = resolveEntityList(draft, command.target);
      if (
        resolved &&
        command.index >= 0 &&
        command.index < resolved.list.length
      ) {
        resolved.list.splice(command.index, 1);
      }
      return;
    }
    case "transferEntity": {
      if (isSameEntityListTarget(command.from, command.to)) {
        return;
      }
      const source = resolveEntityList(draft, command.from);
      const dest = resolveEntityList(draft, command.to);
      if (
        !source ||
        !dest ||
        command.index < 0 ||
        command.index >= source.list.length ||
        (typeof dest.limit === "number" && dest.list.length >= dest.limit)
      ) {
        return;
      }
      const [item] = source.list.splice(command.index, 1);
      if (item) {
        dest.list.push(item);
      }
      return;
    }
    case "clearEntities": {
      const resolved = resolveEntityList(draft, command.target);
      if (resolved && resolved.list.length > 0) {
        resolved.setList([]);
      }
      return;
    }
    case "shufflePile": {
      const pile = draft.players[command.who].pile;
      if (pile.length > 1) {
        draft.players[command.who].pile = shuffleList(
          pile,
          createSeededRng(command.seed ?? draft.iterators.random),
        );
      }
      return;
    }
    case "equipHandCardToCharacter": {
      applyEquipHandCard(
        draft,
        command.who,
        command.cardIndex,
        command.characterId,
        command.replaceExisting,
      );
      return;
    }
    case "setStateVariable": {
      const target =
        getCharacter(draft, command.targetId) ??
        getEntity(draft, command.targetId) ??
        getAttachment(draft, command.targetId);
      if (target && !Object.is(target.variables[command.key], command.value)) {
        Object.assign(target.variables, { [command.key]: command.value });
      }
      return;
    }
    case "addAttachment": {
      const entity = getEntity(draft, command.entityId);
      if (entity) {
        entity.attachments.push(
          castDraft(createAttachmentState(command.definition, allocateId(draft))),
        );
      }
      return;
    }
    case "replaceAttachment": {
      const entity = getEntity(draft, command.entityId);
      if (
        entity &&
        command.index >= 0 &&
        command.index < entity.attachments.length
      ) {
        entity.attachments[command.index] = castDraft(
          createAttachmentState(command.definition, allocateId(draft)),
        );
      }
      return;
    }
    case "moveAttachment": {
      const entity = getEntity(draft, command.entityId);
      if (entity) {
        const next = moveInArray(
          entity.attachments,
          command.index,
          command.delta,
        );
        if (next !== entity.attachments) {
          entity.attachments = next;
        }
      }
      return;
    }
    case "removeAttachment": {
      const entity = getEntity(draft, command.entityId);
      if (
        entity &&
        command.index >= 0 &&
        command.index < entity.attachments.length
      ) {
        entity.attachments.splice(command.index, 1);
      }
      return;
    }
    case "setDiceCount": {
      applySetDiceCount(
        draft,
        command.who,
        command.diceType,
        command.nextCount,
      );
      return;
    }
    case "setDice": {
      const player = draft.players[command.who];
      const nextDice = command.dice.slice(
        0,
        Math.max(0, draft.config.maxDiceCount),
      );
      if (
        nextDice.length !== player.dice.length ||
        nextDice.some((dice, index) => dice !== player.dice[index])
      ) {
        player.dice = nextDice;
      }
      return;
    }
    case "fillDiceType": {
      const player = draft.players[command.who];
      const availableSpace = Math.max(
        0,
        draft.config.maxDiceCount - player.dice.length,
      );
      if (availableSpace > 0) {
        player.dice.push(
          ...Array.from({ length: availableSpace }, () => command.diceType),
        );
      }
      return;
    }
    case "clearDice": {
      const player = draft.players[command.who];
      if (player.dice.length > 0) {
        player.dice = [];
      }
      return;
    }
    case "setPlayerFlag": {
      if (command.flag === "plungingStatus") {
        draft.players[command.who].plungingStatus = command.value;
      } else {
        draft.players[command.who][command.flag] = command.value;
      }
      return;
    }
    case "setRoundSkillRows": {
      const existing = draft.players[command.who].roundSkillLog;
      const nextMap = new Map(
        command.rows.map(([key, value]) => [key, [...value]]),
      );
      const isUnchanged =
        existing.size === nextMap.size &&
        Array.from(nextMap.entries()).every(([key, value]) => {
          const current = existing.get(key);
          return (
            typeof current !== "undefined" &&
            current.length === value.length &&
            current.every((skillId, index) => skillId === value[index])
          );
        });
      if (!isUnchanged) {
        draft.players[command.who].roundSkillLog = nextMap;
      }
      return;
    }
    case "importDeck": {
      const { importCharacters, importInitialPile, importPile } =
        command.options;
      if (!importCharacters && !importInitialPile && !importPile) {
        return;
      }
      if (
        importCharacters &&
        command.deck.characters.some((id) => !draft.data.characters.has(id))
      ) {
        return;
      }
      if (
        (importInitialPile || importPile) &&
        command.deck.cards.some((id) => !draft.data.entities.has(id))
      ) {
        return;
      }
      const player = draft.players[command.who];
      if (importCharacters) {
        player.characters = castDraft(
          buildImportedCharacterStates(draft, command.deck.characters),
        );
        if (player.characters.length > 0) {
          player.activeCharacterId = player.characters[0].id;
        }
      }
      if (importInitialPile) {
        player.initialPile = castDraft(
          sortImportedCards(
            command.deck.cards
              .map((id) => draft.data.entities.get(id))
              .filter((definition) => typeof definition !== "undefined"),
          ),
        );
      }
      if (importPile) {
        player.pile = castDraft(
          buildImportedPileStates(draft, command.deck.cards),
        );
      }
      return;
    }
    case "swapPlayers": {
      const [p0, p1] = draft.players;
      p1.who = 0;
      p0.who = 1;
      draft.players = [p1, p0];
      draft.currentTurn = draft.currentTurn === 0 ? 1 : 0;
      if (draft.config.hostWho === 0 || draft.config.hostWho === 1) {
        draft.config.hostWho = draft.config.hostWho === 0 ? 1 : 0;
      }
      for (const extension of draft.extensions) {
        const swapped = swapExtensionPairsBySchema(
          parseEditableSchema(extension.definition.schema),
          extension.state,
        );
        if (!Object.is(swapped, extension.state)) {
          extension.state = castDraft(swapped);
        }
      }
      return;
    }
    case "healAllCharacters": {
      const targets: readonly PlayerIndex[] =
        typeof command.who === "number" ? [command.who] : [0, 1];
      for (const who of targets) {
        for (const character of draft.players[who].characters) {
          if (
            character &&
            character.variables.alive !== 0 &&
            character.variables.health !== character.variables.maxHealth
          ) {
            character.variables.health = character.variables.maxHealth;
          }
        }
      }
      return;
    }
    case "fillAllEnergy": {
      const targets: readonly PlayerIndex[] =
        typeof command.who === "number" ? [command.who] : [0, 1];
      for (const who of targets) {
        for (const character of draft.players[who].characters) {
          if (!character || character.variables.alive === 0) {
            continue;
          }
          const info = getCharacterEnergy(character);
          if (info.max > 0 && info.current !== info.max) {
            Object.assign(character.variables, {
              [info.variableName]: info.max,
            });
          }
        }
      }
      return;
    }
    case "prepareNewRound": {
      const maxRound = Math.max(1, draft.config.maxRoundsCount - 1);
      draft.roundNumber = Math.min(maxRound, draft.roundNumber + 1);
      draft.phase = "action";
      for (const player of draft.players) {
        player.declaredEnd = false;
        player.hasDefeated = false;
        player.canCharged = false;
        player.plungingStatus = PlungingStatus.NONE;
        player.skipNextTurn = false;
        if (player.roundSkillLog.size > 0) {
          player.roundSkillLog = new Map();
        }
      }
      return;
    }
    case "drawTopCard": {
      const player = draft.players[command.who];
      const availableSpace = Math.max(
        0,
        draft.config.maxHandsCount - player.hands.length,
      );
      const drawCount = Math.min(
        Math.max(0, Math.trunc(command.count ?? 1)),
        player.pile.length,
        availableSpace,
      );
      if (drawCount <= 0) {
        return;
      }
      const drawn = player.pile.splice(0, drawCount);
      player.hands.push(...drawn);
      return;
    }
    case "rollRandomDice": {
      const player = draft.players[command.who];
      const targetCount = Math.min(
        Math.max(0, Math.trunc(command.count ?? 8)),
        Math.max(0, draft.config.maxDiceCount),
      );
      const rng = createSeededRng(command.seed ?? draft.iterators.random);
      const rolled = sortDiceList(
        Array.from(
          { length: targetCount },
          () => DICE_OPTIONS[Math.floor(rng() * DICE_OPTIONS.length)],
        ),
      );
      if (
        rolled.length !== player.dice.length ||
        rolled.some((die, index) => die !== player.dice[index])
      ) {
        player.dice = rolled;
      }
      return;
    }
    default: {
      const unreachable: never = command;
      throw new Error(`Unknown editor command: ${JSON.stringify(unreachable)}`);
    }
  }
}

/** Apply a sequence of {@link EditorCommand}s onto an Immer {@link GameState} draft. */
export function applyEditorCommands(
  draft: Draft<GameState>,
  commands: readonly EditorCommand[],
): void {
  for (const command of commands) {
    applyEditorCommand(draft, command);
  }
}

/** Execute a single {@link EditorCommand} purely via Immer structural sharing. */
export function executeEditorCommand(
  state: GameState,
  command: EditorCommand,
): GameState {
  return produce(state, (draft) => {
    applyEditorCommand(draft, command);
  });
}

/** Execute a batch of {@link EditorCommand}s purely as one Immer structural-sharing transition. */
export function executeEditorCommands(
  state: GameState,
  commands: readonly EditorCommand[],
): GameState {
  if (commands.length === 0) {
    return state;
  }
  return produce(state, (draft) => {
    applyEditorCommands(draft, commands);
  });
}

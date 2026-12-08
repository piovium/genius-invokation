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
  AttachmentDefinition,
  CharacterDefinition,
  EntityDefinition,
  EntityState,
  GameState,
  InsufficientDiceBehavior,
  PhaseType,
  PlungingStatus,
} from "@gi-tcg/core";
import { Aura, type DiceType } from "@gi-tcg/typings";
import type { Draft } from "immer";
import {
  allocateId,
  buildImportedCharacterStates,
  buildImportedPileStates,
  createAttachmentState,
  createCharacterState,
  createEntityState,
} from "./factory";
import { getAttachment, getCharacter, getEntity } from "./lookup";
import {
  filterValidCharacterEntities,
  getEquipmentCategory,
  moveInArray,
  shuffleList,
  sortImportedCards,
} from "./rules";
import type {
  CardCollectionArea,
  ParsedDeckCode,
  PlayerEntityArea,
  PlayerFlagKey,
  PlayerIndex,
} from "./types";

export type EditorCommand =
  | { readonly type: "setRandomSeed"; readonly seed: number }
  | { readonly type: "setPhase"; readonly phase: PhaseType }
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
      readonly type: "setCharacterVariable";
      readonly characterId: number;
      readonly key: string;
      readonly value: number;
    }
  | {
      readonly type: "setCharacterEnergy";
      readonly characterId: number;
      readonly value: number;
    }
  | {
      readonly type: "setCharacterAura";
      readonly characterId: number;
      readonly aura: Aura;
    }
  | {
      readonly type: "addCharacterEntity";
      readonly characterId: number;
      readonly definition: EntityDefinition;
    }
  | {
      readonly type: "replaceCharacterEntity";
      readonly characterId: number;
      readonly index: number;
      readonly definition: EntityDefinition;
    }
  | {
      readonly type: "moveCharacterEntity";
      readonly characterId: number;
      readonly index: number;
      readonly delta: number;
    }
  | {
      readonly type: "removeCharacterEntity";
      readonly characterId: number;
      readonly index: number;
    }
  | {
      readonly type: "addAreaEntity";
      readonly who: PlayerIndex;
      readonly area: PlayerEntityArea;
      readonly definition: EntityDefinition;
    }
  | {
      readonly type: "replaceAreaEntity";
      readonly who: PlayerIndex;
      readonly area: PlayerEntityArea;
      readonly index: number;
      readonly definition: EntityDefinition;
    }
  | {
      readonly type: "moveAreaEntity";
      readonly who: PlayerIndex;
      readonly area: PlayerEntityArea;
      readonly index: number;
      readonly delta: number;
    }
  | {
      readonly type: "removeAreaEntity";
      readonly who: PlayerIndex;
      readonly area: PlayerEntityArea;
      readonly index: number;
    }
  | {
      readonly type: "returnSupportToHands";
      readonly who: PlayerIndex;
      readonly index: number;
    }
  | {
      readonly type: "addCardToCollection";
      readonly who: PlayerIndex;
      readonly area: CardCollectionArea;
      readonly definition: EntityDefinition;
      readonly position?: "start" | "end";
    }
  | { readonly type: "shufflePile"; readonly who: PlayerIndex }
  | {
      readonly type: "moveCardInCollection";
      readonly who: PlayerIndex;
      readonly area: CardCollectionArea;
      readonly index: number;
      readonly delta: number;
    }
  | {
      readonly type: "removeCardFromCollection";
      readonly who: PlayerIndex;
      readonly area: CardCollectionArea;
      readonly index: number;
    }
  | {
      readonly type: "transferCard";
      readonly who: PlayerIndex;
      readonly from: CardCollectionArea;
      readonly to: CardCollectionArea;
      readonly index: number;
    }
  | {
      readonly type: "moveHandCardToSupports";
      readonly who: PlayerIndex;
      readonly index: number;
    }
  | {
      readonly type: "equipHandCardToCharacter";
      readonly who: PlayerIndex;
      readonly cardIndex: number;
      readonly characterId: number;
      readonly replaceExisting: boolean;
    }
  | {
      readonly type: "setEntityVariable";
      readonly entityId: number;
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
      readonly type: "setAttachmentVariable";
      readonly attachmentId: number;
      readonly key: string;
      readonly value: number;
    }
  | {
      readonly type: "setDiceCount";
      readonly who: PlayerIndex;
      readonly diceType: DiceType;
      readonly nextCount: number;
    }
  | {
      readonly type: "fillDiceType";
      readonly who: PlayerIndex;
      readonly diceType: DiceType;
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
      readonly flag: Exclude<PlayerFlagKey, "plungingStatus">;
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
    };

export type DispatchEditorCommand = (command: EditorCommand) => void;

function assertNever(value: never): never {
  throw new Error(`Unhandled editor command: ${JSON.stringify(value)}`);
}

function getAreaLimit(
  draft: Draft<GameState>,
  area: PlayerEntityArea,
): number | undefined {
  switch (area) {
    case "supports":
      return draft.config.maxSupportsCount;
    case "summons":
      return draft.config.maxSummonsCount;
    case "combatStatuses":
      return undefined;
  }
}

function applyDefeatCharacter(draft: Draft<GameState>, characterId: number) {
  const target = getCharacter(draft, characterId);
  if (!target) {
    return;
  }
  target.variables.health = 0;
  target.variables.energy = 0;
  if (target.definition.specialEnergy) {
    target.variables[target.definition.specialEnergy.variableName] = 0;
  }
  target.variables.aura = Aura.None;
  target.variables.alive = 0;
  target.entities = [];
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
  nextCharacter.entities = validEntities as Draft<EntityState>[];
  player.characters[characterIndex] = nextCharacter;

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
  const destination = getCharacter(draft, characterId);
  if (!destination || cardIndex < 0 || cardIndex >= player.hands.length) {
    return;
  }
  const [item] = player.hands.splice(cardIndex, 1);
  if (!item) {
    return;
  }
  if (replaceExisting) {
    const category = getEquipmentCategory(item.definition);
    const existingIndex = destination.entities.findIndex(
      (entity) =>
        entity.definition.type === "equipment" &&
        getEquipmentCategory(entity.definition) === category,
    );
    if (existingIndex !== -1) {
      destination.entities.splice(existingIndex, 1);
    }
  }
  destination.entities.push(item);
}

function applySetDiceCount(
  draft: Draft<GameState>,
  who: PlayerIndex,
  diceType: DiceType,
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
      if (extension) {
        extension.state = command.nextState;
      }
      return;
    }
    case "moveCharacter": {
      const player = draft.players[command.who];
      player.characters = moveInArray(
        player.characters,
        command.index,
        command.delta,
      );
      return;
    }
    case "setActiveCharacter": {
      draft.players[command.who].activeCharacterId = command.characterId;
      return;
    }
    case "defeatCharacter": {
      applyDefeatCharacter(draft, command.characterId);
      return;
    }
    case "reviveCharacter": {
      const target = getCharacter(draft, command.characterId);
      if (target) {
        target.variables.health = 1;
        target.variables.alive = 1;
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
    case "setCharacterVariable": {
      const target = getCharacter(draft, command.characterId);
      if (target) {
        target.variables[command.key] = command.value;
      }
      return;
    }
    case "setCharacterEnergy": {
      const target = getCharacter(draft, command.characterId);
      if (target) {
        const key = target.definition.specialEnergy?.variableName ?? "energy";
        target.variables[key] = command.value;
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
    case "addCharacterEntity": {
      const target = getCharacter(draft, command.characterId);
      if (target) {
        target.entities.push(
          createEntityState(command.definition, allocateId(draft)),
        );
      }
      return;
    }
    case "replaceCharacterEntity": {
      const target = getCharacter(draft, command.characterId);
      if (
        target &&
        command.index >= 0 &&
        command.index < target.entities.length
      ) {
        target.entities[command.index] = createEntityState(
          command.definition,
          allocateId(draft),
        );
      }
      return;
    }
    case "moveCharacterEntity": {
      const target = getCharacter(draft, command.characterId);
      if (target) {
        target.entities = moveInArray(
          target.entities,
          command.index,
          command.delta,
        );
      }
      return;
    }
    case "removeCharacterEntity": {
      const target = getCharacter(draft, command.characterId);
      if (target) {
        target.entities.splice(command.index, 1);
      }
      return;
    }
    case "addAreaEntity": {
      const target = draft.players[command.who][command.area];
      const limit = getAreaLimit(draft, command.area);
      if (typeof limit === "number" && target.length >= limit) {
        return;
      }
      target.push(createEntityState(command.definition, allocateId(draft)));
      return;
    }
    case "replaceAreaEntity": {
      const target = draft.players[command.who][command.area];
      if (command.index >= 0 && command.index < target.length) {
        target[command.index] = createEntityState(
          command.definition,
          allocateId(draft),
        );
      }
      return;
    }
    case "moveAreaEntity": {
      draft.players[command.who][command.area] = moveInArray(
        draft.players[command.who][command.area],
        command.index,
        command.delta,
      );
      return;
    }
    case "removeAreaEntity": {
      draft.players[command.who][command.area].splice(command.index, 1);
      return;
    }
    case "returnSupportToHands": {
      const player = draft.players[command.who];
      if (player.hands.length >= draft.config.maxHandsCount) {
        return;
      }
      const [item] = player.supports.splice(command.index, 1);
      if (item) {
        player.hands.push(item);
      }
      return;
    }
    case "addCardToCollection": {
      const player = draft.players[command.who];
      const limit =
        command.area === "pile"
          ? draft.config.maxPileCount
          : draft.config.maxHandsCount;
      if (player[command.area].length >= limit) {
        return;
      }
      const nextCard = createEntityState(command.definition, allocateId(draft));
      if (command.position === "start") {
        player[command.area].unshift(nextCard);
      } else {
        player[command.area].push(nextCard);
      }
      return;
    }
    case "shufflePile": {
      draft.players[command.who].pile = shuffleList(
        draft.players[command.who].pile,
      );
      return;
    }
    case "moveCardInCollection": {
      draft.players[command.who][command.area] = moveInArray(
        draft.players[command.who][command.area],
        command.index,
        command.delta,
      );
      return;
    }
    case "removeCardFromCollection": {
      draft.players[command.who][command.area].splice(command.index, 1);
      return;
    }
    case "transferCard": {
      const player = draft.players[command.who];
      const targetLimit =
        command.to === "pile"
          ? draft.config.maxPileCount
          : draft.config.maxHandsCount;
      if (player[command.to].length >= targetLimit) {
        return;
      }
      const [item] = player[command.from].splice(command.index, 1);
      if (item) {
        player[command.to].push(item);
      }
      return;
    }
    case "moveHandCardToSupports": {
      const player = draft.players[command.who];
      if (player.supports.length >= draft.config.maxSupportsCount) {
        return;
      }
      const [item] = player.hands.splice(command.index, 1);
      if (item) {
        player.supports.push(item);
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
    case "setEntityVariable": {
      const entity = getEntity(draft, command.entityId);
      if (entity) {
        entity.variables[command.key] = command.value;
      }
      return;
    }
    case "addAttachment": {
      const entity = getEntity(draft, command.entityId);
      if (entity) {
        entity.attachments.push(
          createAttachmentState(command.definition, allocateId(draft)),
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
        entity.attachments[command.index] = createAttachmentState(
          command.definition,
          allocateId(draft),
        );
      }
      return;
    }
    case "moveAttachment": {
      const entity = getEntity(draft, command.entityId);
      if (entity) {
        entity.attachments = moveInArray(
          entity.attachments,
          command.index,
          command.delta,
        );
      }
      return;
    }
    case "removeAttachment": {
      const entity = getEntity(draft, command.entityId);
      if (entity) {
        entity.attachments.splice(command.index, 1);
      }
      return;
    }
    case "setAttachmentVariable": {
      const attachment = getAttachment(draft, command.attachmentId);
      if (attachment) {
        attachment.variables[command.key] = command.value;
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
    case "fillDiceType": {
      const player = draft.players[command.who];
      const availableSpace = Math.max(
        0,
        draft.config.maxDiceCount - player.dice.length,
      );
      player.dice.push(
        ...Array.from({ length: availableSpace }, () => command.diceType),
      );
      return;
    }
    case "clearDice": {
      draft.players[command.who].dice = [];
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
      draft.players[command.who].roundSkillLog = new Map(
        command.rows.map(([key, value]) => [key, [...value]]),
      );
      return;
    }
    case "importDeck": {
      const player = draft.players[command.who];
      if (command.options.importCharacters) {
        player.characters = buildImportedCharacterStates(
          draft,
          command.deck.characters,
        );
        player.activeCharacterId = player.characters[0].id;
      }
      if (command.options.importInitialPile) {
        player.initialPile = sortImportedCards(
          command.deck.cards
            .map((id) => draft.data.entities.get(id))
            .filter((definition): definition is Draft<EntityDefinition> =>
              Boolean(definition),
            ),
        );
      }
      if (command.options.importPile) {
        player.pile = buildImportedPileStates(draft, command.deck.cards);
      }
      return;
    }
    default: {
      return assertNever(command);
    }
  }
}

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
  LoosePlayerState,
  PlayerEntityArea,
  PlayerIndex,
} from "./types";

export function setRandomSeed(draft: Draft<GameState>, seed: number) {
  draft.config.randomSeed = seed;
  draft.iterators.random = seed;
}

export function setPhase(draft: Draft<GameState>, phase: PhaseType) {
  draft.phase = phase;
}

export function setRoundNumber(draft: Draft<GameState>, roundNumber: number) {
  draft.roundNumber = roundNumber;
}

export function setCurrentTurn(draft: Draft<GameState>, who: PlayerIndex) {
  draft.currentTurn = who;
}

export function setInsufficientDiceBehavior(
  draft: Draft<GameState>,
  behavior: InsufficientDiceBehavior,
) {
  draft.config.unexpectedInsufficientDice = behavior;
}

export function setHostRelatedExecution(
  draft: Draft<GameState>,
  enabled: boolean,
) {
  draft.config.hostRelatedExecution = enabled;
}

export function setHostWho(draft: Draft<GameState>, who: PlayerIndex) {
  draft.config.hostWho = who;
}

export function setExtensionState(
  draft: Draft<GameState>,
  index: number,
  nextState: unknown,
) {
  const extension = draft.extensions[index];
  if (extension) {
    extension.state = nextState;
  }
}

export function moveCharacter(
  draft: Draft<GameState>,
  who: PlayerIndex,
  index: number,
  delta: number,
) {
  const player = draft.players[who];
  player.characters = moveInArray(player.characters, index, delta);
}

export function setActiveCharacter(
  draft: Draft<GameState>,
  who: PlayerIndex,
  characterId: number,
) {
  draft.players[who].activeCharacterId = characterId;
}

export function defeatCharacter(draft: Draft<GameState>, characterId: number) {
  const target = getCharacter(draft, characterId);
  if (!target) {
    return;
  }
  target.variables.health = 0;
  target.variables.energy = 0;
  target.variables.aura = Aura.None;
  target.variables.alive = 0;
  target.entities = [];
}

export function reviveCharacter(draft: Draft<GameState>, characterId: number) {
  const target = getCharacter(draft, characterId);
  if (!target) {
    return;
  }
  target.variables.health = 1;
  target.variables.alive = 1;
}

export function replaceCharacter(
  draft: Draft<GameState>,
  who: PlayerIndex,
  characterIndex: number,
  definition: CharacterDefinition,
) {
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

export function setCharacterVariable(
  draft: Draft<GameState>,
  characterId: number,
  key: string,
  value: number,
) {
  const target = getCharacter(draft, characterId);
  if (target) {
    target.variables[key] = value;
  }
}

export function setCharacterEnergy(
  draft: Draft<GameState>,
  characterId: number,
  value: number,
) {
  const target = getCharacter(draft, characterId);
  if (!target) {
    return;
  }
  const key = target.definition.specialEnergy?.variableName ?? "energy";
  target.variables[key] = value;
}

export function setCharacterAura(
  draft: Draft<GameState>,
  characterId: number,
  aura: Aura,
) {
  const target = getCharacter(draft, characterId);
  if (target) {
    target.variables.aura = aura;
  }
}

export function addCharacterEntity(
  draft: Draft<GameState>,
  characterId: number,
  definition: EntityDefinition,
) {
  const target = getCharacter(draft, characterId);
  if (target) {
    target.entities.push(createEntityState(definition, allocateId(draft)));
  }
}

export function replaceCharacterEntity(
  draft: Draft<GameState>,
  characterId: number,
  index: number,
  definition: EntityDefinition,
) {
  const target = getCharacter(draft, characterId);
  if (target && index >= 0 && index < target.entities.length) {
    target.entities[index] = createEntityState(definition, allocateId(draft));
  }
}

export function moveCharacterEntity(
  draft: Draft<GameState>,
  characterId: number,
  index: number,
  delta: number,
) {
  const target = getCharacter(draft, characterId);
  if (target) {
    target.entities = moveInArray(target.entities, index, delta);
  }
}

export function removeCharacterEntity(
  draft: Draft<GameState>,
  characterId: number,
  index: number,
) {
  const target = getCharacter(draft, characterId);
  if (target) {
    target.entities.splice(index, 1);
  }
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

export function addAreaEntity(
  draft: Draft<GameState>,
  who: PlayerIndex,
  area: PlayerEntityArea,
  definition: EntityDefinition,
) {
  const target = draft.players[who][area];
  const limit = getAreaLimit(draft, area);
  if (typeof limit === "number" && target.length >= limit) {
    return;
  }
  target.push(createEntityState(definition, allocateId(draft)));
}

export function replaceAreaEntity(
  draft: Draft<GameState>,
  who: PlayerIndex,
  area: PlayerEntityArea,
  index: number,
  definition: EntityDefinition,
) {
  const target = draft.players[who][area];
  if (index >= 0 && index < target.length) {
    target[index] = createEntityState(definition, allocateId(draft));
  }
}

export function moveAreaEntity(
  draft: Draft<GameState>,
  who: PlayerIndex,
  area: PlayerEntityArea,
  index: number,
  delta: number,
) {
  draft.players[who][area] = moveInArray(
    draft.players[who][area],
    index,
    delta,
  );
}

export function removeAreaEntity(
  draft: Draft<GameState>,
  who: PlayerIndex,
  area: PlayerEntityArea,
  index: number,
) {
  draft.players[who][area].splice(index, 1);
}

export function returnSupportToHands(
  draft: Draft<GameState>,
  who: PlayerIndex,
  index: number,
) {
  const player = draft.players[who];
  if (player.hands.length >= draft.config.maxHandsCount) {
    return;
  }
  const [item] = player.supports.splice(index, 1);
  if (item) {
    player.hands.push(item);
  }
}

export function addCardToCollection(
  draft: Draft<GameState>,
  who: PlayerIndex,
  area: CardCollectionArea,
  definition: EntityDefinition,
  position: "start" | "end" = "end",
) {
  const player = draft.players[who];
  const limit =
    area === "pile" ? draft.config.maxPileCount : draft.config.maxHandsCount;
  if (player[area].length >= limit) {
    return;
  }
  const nextCard = createEntityState(definition, allocateId(draft));
  if (position === "start") {
    player[area].unshift(nextCard);
  } else {
    player[area].push(nextCard);
  }
}

export function shufflePile(draft: Draft<GameState>, who: PlayerIndex) {
  draft.players[who].pile = shuffleList(draft.players[who].pile);
}

export function moveCardInCollection(
  draft: Draft<GameState>,
  who: PlayerIndex,
  area: CardCollectionArea,
  index: number,
  delta: number,
) {
  draft.players[who][area] = moveInArray(
    draft.players[who][area],
    index,
    delta,
  );
}

export function removeCardFromCollection(
  draft: Draft<GameState>,
  who: PlayerIndex,
  area: CardCollectionArea,
  index: number,
) {
  draft.players[who][area].splice(index, 1);
}

export function transferCard(
  draft: Draft<GameState>,
  who: PlayerIndex,
  from: CardCollectionArea,
  to: CardCollectionArea,
  index: number,
) {
  const player = draft.players[who];
  const targetLimit =
    to === "pile" ? draft.config.maxPileCount : draft.config.maxHandsCount;
  if (player[to].length >= targetLimit) {
    return;
  }
  const [item] = player[from].splice(index, 1);
  if (item) {
    player[to].push(item);
  }
}

export function moveHandCardToSupports(
  draft: Draft<GameState>,
  who: PlayerIndex,
  index: number,
) {
  const player = draft.players[who];
  if (player.supports.length >= draft.config.maxSupportsCount) {
    return;
  }
  const [item] = player.hands.splice(index, 1);
  if (item) {
    player.supports.push(item);
  }
}

export function equipHandCardToCharacter(
  draft: Draft<GameState>,
  who: PlayerIndex,
  cardIndex: number,
  characterId: number,
  replaceExisting: boolean,
) {
  const player = draft.players[who];
  const [item] = player.hands.splice(cardIndex, 1);
  if (!item) {
    return;
  }
  const destination = getCharacter(draft, characterId);
  if (!destination) {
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

export function setEntityVariable(
  draft: Draft<GameState>,
  entityId: number,
  key: string,
  value: number,
) {
  const entity = getEntity(draft, entityId);
  if (entity) {
    entity.variables[key] = value;
  }
}

export function addAttachment(
  draft: Draft<GameState>,
  entityId: number,
  definition: AttachmentDefinition,
) {
  const entity = getEntity(draft, entityId);
  if (entity) {
    entity.attachments.push(
      createAttachmentState(definition, allocateId(draft)),
    );
  }
}

export function replaceAttachment(
  draft: Draft<GameState>,
  entityId: number,
  index: number,
  definition: AttachmentDefinition,
) {
  const entity = getEntity(draft, entityId);
  if (entity && index >= 0 && index < entity.attachments.length) {
    entity.attachments[index] = createAttachmentState(
      definition,
      allocateId(draft),
    );
  }
}

export function moveAttachment(
  draft: Draft<GameState>,
  entityId: number,
  index: number,
  delta: number,
) {
  const entity = getEntity(draft, entityId);
  if (entity) {
    entity.attachments = moveInArray(entity.attachments, index, delta);
  }
}

export function removeAttachment(
  draft: Draft<GameState>,
  entityId: number,
  index: number,
) {
  const entity = getEntity(draft, entityId);
  if (entity) {
    entity.attachments.splice(index, 1);
  }
}

export function setAttachmentVariable(
  draft: Draft<GameState>,
  attachmentId: number,
  key: string,
  value: number,
) {
  const attachment = getAttachment(draft, attachmentId);
  if (attachment) {
    attachment.variables[key] = value;
  }
}

export function setDiceCount(
  draft: Draft<GameState>,
  who: PlayerIndex,
  diceType: DiceType,
  nextCount: number,
) {
  const player = draft.players[who];
  const clampedTarget = Math.max(0, nextCount);
  const currentCount = player.dice.filter((dice) => dice === diceType).length;

  if (clampedTarget > currentCount) {
    const availableSpace = draft.config.maxDiceCount - player.dice.length;
    const actualAdd = Math.min(clampedTarget - currentCount, availableSpace);
    for (let i = 0; i < actualAdd; i += 1) {
      player.dice.push(diceType);
    }
    return;
  }

  if (clampedTarget < currentCount) {
    let toRemove = currentCount - clampedTarget;
    player.dice = player.dice.filter((dice) => {
      if (dice === diceType && toRemove > 0) {
        toRemove -= 1;
        return false;
      }
      return true;
    });
  }
}

export function fillDiceType(
  draft: Draft<GameState>,
  who: PlayerIndex,
  diceType: DiceType,
) {
  const player = draft.players[who];
  const availableSpace = draft.config.maxDiceCount - player.dice.length;
  for (let i = 0; i < availableSpace; i += 1) {
    player.dice.push(diceType);
  }
}

export function clearDice(draft: Draft<GameState>, who: PlayerIndex) {
  draft.players[who].dice = [];
}

export function setPlayerField<K extends keyof LoosePlayerState>(
  draft: Draft<GameState>,
  who: PlayerIndex,
  field: K,
  value: LoosePlayerState[K],
) {
  (draft.players[who] as LoosePlayerState)[field] = value;
}

export function setRoundSkillRows(
  draft: Draft<GameState>,
  who: PlayerIndex,
  rows: readonly (readonly [number, number[]])[],
) {
  draft.players[who].roundSkillLog = new Map(
    rows.map(([key, value]) => [key, [...value]]),
  );
}

export function importDeckToPlayer(
  draft: Draft<GameState>,
  who: PlayerIndex,
  deck: { readonly characters: readonly number[]; readonly cards: readonly number[] },
  options: {
    readonly importCharacters: boolean;
    readonly importInitialPile: boolean;
    readonly importPile: boolean;
  },
) {
  const player = draft.players[who];
  if (options.importCharacters) {
    player.characters = buildImportedCharacterStates(draft, deck.characters);
    player.activeCharacterId = player.characters[0].id;
  }
  if (options.importInitialPile) {
    player.initialPile = sortImportedCards(
      deck.cards.map((id) => {
        const definition = draft.data.entities.get(id);
        if (!definition) {
          throw new Error(`卡牌 ${id} 不存在`);
        }
        return definition as Draft<EntityDefinition>;
      }),
    );
  }
  if (options.importPile) {
    player.pile = buildImportedPileStates(draft, deck.cards);
  }
}

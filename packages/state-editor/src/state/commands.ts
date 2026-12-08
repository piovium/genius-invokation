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
  Variables,
} from "@gi-tcg/core";
import { Aura, type DiceType } from "@gi-tcg/typings";
import type { Draft } from "immer";
import {
  allocateId,
  buildImportedCharacterStates,
  buildImportedPileStates,
  cloneGameState,
  createAttachmentState,
  createCharacterState,
  createEntityState,
} from "./factory";
import { getAttachment, getCharacter, getEntity } from "./lookup";
import {
  filterValidCharacterEntities,
  findExistingCategoryConflict,
  moveInArray,
  shuffleList,
  sortImportedCards,
} from "./rules";
import type {
  EntityListTarget,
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
  | { readonly type: "shufflePile"; readonly who: PlayerIndex }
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
      readonly diceType: DiceType;
      readonly nextCount: number;
    }
  | {
      readonly type: "setDice";
      readonly who: PlayerIndex;
      readonly dice: readonly DiceType[];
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

type CommandByType<K extends EditorCommand["type"]> = Extract<
  EditorCommand,
  { type: K }
>;

interface CommandSpec<K extends EditorCommand["type"]> {
  readonly apply: (draft: Draft<GameState>, command: CommandByType<K>) => void;
  readonly coalesceKey?: (command: CommandByType<K>) => string;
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
    case "area": {
      const player = draft.players[target.who];
      return {
        list: player[target.area],
        setList: (next) => {
          player[target.area] = next;
        },
        limit: getAreaLimit(draft, target.area),
      };
    }
    case "collection": {
      const player = draft.players[target.who];
      return {
        list: player[target.area],
        setList: (next) => {
          player[target.area] = next;
        },
        limit:
          target.area === "pile"
            ? draft.config.maxPileCount
            : draft.config.maxHandsCount,
      };
    }
  }
}

function applyDefeatCharacter(draft: Draft<GameState>, characterId: number) {
  const target = getCharacter(draft, characterId);
  if (!target) {
    return;
  }
  target.variables.health = 0;
  const energyKey = target.definition.specialEnergy?.variableName ?? "energy";
  target.variables[energyKey] = 0;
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
    const conflict = findExistingCategoryConflict(
      destination.entities as readonly EntityState[],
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

const COMMAND_SPECS: {
  readonly [K in EditorCommand["type"]]: CommandSpec<K>;
} = {
  setRandomSeed: {
    coalesceKey: () => "global:randomSeed",
    apply: (draft, cmd) => {
      draft.config.randomSeed = cmd.seed;
      draft.iterators.random = cmd.seed;
    },
  },
  setPhase: {
    apply: (draft, cmd) => {
      draft.phase = cmd.phase;
    },
  },
  setRoundNumber: {
    coalesceKey: () => "global:roundNumber",
    apply: (draft, cmd) => {
      draft.roundNumber = cmd.roundNumber;
    },
  },
  setCurrentTurn: {
    apply: (draft, cmd) => {
      draft.currentTurn = cmd.who;
    },
  },
  setInsufficientDiceBehavior: {
    apply: (draft, cmd) => {
      draft.config.unexpectedInsufficientDice = cmd.behavior;
    },
  },
  setHostRelatedExecution: {
    apply: (draft, cmd) => {
      draft.config.hostRelatedExecution = cmd.enabled;
    },
  },
  setHostWho: {
    apply: (draft, cmd) => {
      draft.config.hostWho = cmd.who;
    },
  },
  setExtensionState: {
    apply: (draft, cmd) => {
      const extension = draft.extensions[cmd.index];
      if (extension) {
        extension.state = cmd.nextState;
      }
    },
  },
  moveCharacter: {
    apply: (draft, cmd) => {
      const player = draft.players[cmd.who];
      player.characters = moveInArray(player.characters, cmd.index, cmd.delta);
    },
  },
  setActiveCharacter: {
    apply: (draft, cmd) => {
      draft.players[cmd.who].activeCharacterId = cmd.characterId;
    },
  },
  defeatCharacter: {
    apply: (draft, cmd) => {
      applyDefeatCharacter(draft, cmd.characterId);
    },
  },
  reviveCharacter: {
    apply: (draft, cmd) => {
      const target = getCharacter(draft, cmd.characterId);
      if (target) {
        target.variables.health = 1;
        target.variables.alive = 1;
      }
    },
  },
  replaceCharacter: {
    apply: (draft, cmd) => {
      applyReplaceCharacter(
        draft,
        cmd.who,
        cmd.characterIndex,
        cmd.definition,
      );
    },
  },
  setCharacterEnergy: {
    coalesceKey: (cmd) => `char:${cmd.characterId}:energy`,
    apply: (draft, cmd) => {
      const target = getCharacter(draft, cmd.characterId);
      if (target) {
        const key = target.definition.specialEnergy?.variableName ?? "energy";
        target.variables[key] = cmd.value;
      }
    },
  },
  setCharacterAura: {
    apply: (draft, cmd) => {
      const target = getCharacter(draft, cmd.characterId);
      if (target) {
        target.variables.aura = cmd.aura;
      }
    },
  },
  addEntity: {
    apply: (draft, cmd) => {
      const resolved = resolveEntityList(draft, cmd.target);
      if (
        !resolved ||
        (typeof resolved.limit === "number" &&
          resolved.list.length >= resolved.limit)
      ) {
        return;
      }
      const nextEntity = createEntityState(cmd.definition, allocateId(draft));
      if (cmd.position === "start") {
        resolved.list.unshift(nextEntity);
      } else {
        resolved.list.push(nextEntity);
      }
    },
  },
  replaceEntity: {
    apply: (draft, cmd) => {
      const resolved = resolveEntityList(draft, cmd.target);
      if (resolved && cmd.index >= 0 && cmd.index < resolved.list.length) {
        resolved.list[cmd.index] = createEntityState(
          cmd.definition,
          allocateId(draft),
        );
      }
    },
  },
  moveEntity: {
    apply: (draft, cmd) => {
      const resolved = resolveEntityList(draft, cmd.target);
      if (resolved) {
        resolved.setList(moveInArray(resolved.list, cmd.index, cmd.delta));
      }
    },
  },
  removeEntity: {
    apply: (draft, cmd) => {
      const resolved = resolveEntityList(draft, cmd.target);
      if (resolved && cmd.index >= 0 && cmd.index < resolved.list.length) {
        resolved.list.splice(cmd.index, 1);
      }
    },
  },
  transferEntity: {
    apply: (draft, cmd) => {
      const source = resolveEntityList(draft, cmd.from);
      const dest = resolveEntityList(draft, cmd.to);
      if (
        !source ||
        !dest ||
        cmd.index < 0 ||
        cmd.index >= source.list.length ||
        (typeof dest.limit === "number" && dest.list.length >= dest.limit)
      ) {
        return;
      }
      const [item] = source.list.splice(cmd.index, 1);
      if (item) {
        dest.list.push(item);
      }
    },
  },
  clearEntities: {
    apply: (draft, cmd) => {
      const resolved = resolveEntityList(draft, cmd.target);
      if (resolved) {
        resolved.setList([]);
      }
    },
  },
  shufflePile: {
    apply: (draft, cmd) => {
      draft.players[cmd.who].pile = shuffleList(draft.players[cmd.who].pile);
    },
  },
  equipHandCardToCharacter: {
    apply: (draft, cmd) => {
      applyEquipHandCard(
        draft,
        cmd.who,
        cmd.cardIndex,
        cmd.characterId,
        cmd.replaceExisting,
      );
    },
  },
  setStateVariable: {
    coalesceKey: (cmd) => `var:${cmd.targetId}:${cmd.key}`,
    apply: (draft, cmd) => {
      const target =
        getCharacter(draft, cmd.targetId) ??
        getEntity(draft, cmd.targetId) ??
        getAttachment(draft, cmd.targetId);
      if (target) {
        (target.variables as Draft<Variables>)[cmd.key] = cmd.value;
      }
    },
  },
  addAttachment: {
    apply: (draft, cmd) => {
      const entity = getEntity(draft, cmd.entityId);
      if (entity) {
        entity.attachments.push(
          createAttachmentState(cmd.definition, allocateId(draft)),
        );
      }
    },
  },
  replaceAttachment: {
    apply: (draft, cmd) => {
      const entity = getEntity(draft, cmd.entityId);
      if (
        entity &&
        cmd.index >= 0 &&
        cmd.index < entity.attachments.length
      ) {
        entity.attachments[cmd.index] = createAttachmentState(
          cmd.definition,
          allocateId(draft),
        );
      }
    },
  },
  moveAttachment: {
    apply: (draft, cmd) => {
      const entity = getEntity(draft, cmd.entityId);
      if (entity) {
        entity.attachments = moveInArray(
          entity.attachments,
          cmd.index,
          cmd.delta,
        );
      }
    },
  },
  removeAttachment: {
    apply: (draft, cmd) => {
      const entity = getEntity(draft, cmd.entityId);
      if (entity && cmd.index >= 0 && cmd.index < entity.attachments.length) {
        entity.attachments.splice(cmd.index, 1);
      }
    },
  },
  setDiceCount: {
    coalesceKey: (cmd) => `dice:${cmd.who}:${cmd.diceType}`,
    apply: (draft, cmd) => {
      applySetDiceCount(draft, cmd.who, cmd.diceType, cmd.nextCount);
    },
  },
  setDice: {
    apply: (draft, cmd) => {
      draft.players[cmd.who].dice = cmd.dice.slice(
        0,
        Math.max(0, draft.config.maxDiceCount),
      );
    },
  },
  fillDiceType: {
    apply: (draft, cmd) => {
      const player = draft.players[cmd.who];
      const availableSpace = Math.max(
        0,
        draft.config.maxDiceCount - player.dice.length,
      );
      player.dice.push(
        ...Array.from({ length: availableSpace }, () => cmd.diceType),
      );
    },
  },
  clearDice: {
    apply: (draft, cmd) => {
      draft.players[cmd.who].dice = [];
    },
  },
  setPlayerFlag: {
    apply: (draft, cmd) => {
      if (cmd.flag === "plungingStatus") {
        draft.players[cmd.who].plungingStatus = cmd.value;
      } else {
        draft.players[cmd.who][cmd.flag] = cmd.value;
      }
    },
  },
  setRoundSkillRows: {
    apply: (draft, cmd) => {
      draft.players[cmd.who].roundSkillLog = new Map(
        cmd.rows.map(([key, value]) => [key, [...value]]),
      );
    },
  },
  importDeck: {
    apply: (draft, cmd) => {
      const player = draft.players[cmd.who];
      if (cmd.options.importCharacters) {
        player.characters = buildImportedCharacterStates(
          draft,
          cmd.deck.characters,
        );
        if (player.characters.length > 0) {
          player.activeCharacterId = player.characters[0].id;
        }
      }
      if (cmd.options.importInitialPile) {
        player.initialPile = sortImportedCards(
          cmd.deck.cards
            .map((id) => draft.data.entities.get(id))
            .filter((definition) => typeof definition !== "undefined"),
        ) as Draft<EntityDefinition>[];
      }
      if (cmd.options.importPile) {
        player.pile = buildImportedPileStates(draft, cmd.deck.cards);
      }
    },
  },
};

export function getCommandCoalesceKey(command: EditorCommand): string | null {
  const spec = COMMAND_SPECS[command.type];
  return spec.coalesceKey ? spec.coalesceKey(command as never) : null;
}

export function applyEditorCommand(
  draft: Draft<GameState>,
  command: EditorCommand,
): void {
  COMMAND_SPECS[command.type].apply(draft, command as never);
}

export function applyEditorCommands(
  draft: Draft<GameState>,
  commands: readonly EditorCommand[],
): void {
  for (const command of commands) {
    applyEditorCommand(draft, command);
  }
}

export function executeEditorCommand(
  state: GameState,
  command: EditorCommand,
): GameState {
  const next = cloneGameState(state);
  applyEditorCommand(next as Draft<GameState>, command);
  return next;
}

export function executeEditorCommands(
  state: GameState,
  commands: readonly EditorCommand[],
): GameState {
  const next = cloneGameState(state);
  applyEditorCommands(next as Draft<GameState>, commands);
  return next;
}

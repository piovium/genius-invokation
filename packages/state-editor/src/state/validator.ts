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
  AttachmentState,
  CharacterState,
  EntityState,
  GameState,
} from "@gi-tcg/core";
import { Aura } from "@gi-tcg/typings";
import type { I18nKey, Locale, Translator } from "../i18n";
import {
  DICE_OPTIONS,
  EDITABLE_AURA_SET,
  EDITABLE_PHASE_SET,
} from "./constants";
import { getSafeName } from "./assets";
import { getCharacter, walkGameStates } from "./lookup";
import { allocateNextId, updateRoundSkillLog } from "./mutations";
import { parseEditableSchema, validateEditableSchemaValue } from "./schema";
import type {
  CapacityArea,
  EditorCatalog,
  EditorSection,
  EntityListTarget,
  MutableDraft,
  PlayerIndex,
  ValidationIssue,
  ValidationIssueTarget,
} from "./types";

const CAPACITY_AREA_KEYS = {
  hands: "val.handsLimitExceeded",
  pile: "val.pileLimitExceeded",
  supports: "val.supportsLimitExceeded",
  summons: "val.summonsLimitExceeded",
  dice: "val.diceLimitExceeded",
} as const satisfies Record<CapacityArea, I18nKey>;

function validateSafeInteger(
  value: number | undefined,
  label: string,
  issues: ValidationIssue[],
  section: EditorSection,
  t: Translator,
  target?: ValidationIssueTarget,
) {
  if (!Number.isSafeInteger(value)) {
    issues.push({
      message: t("val.notSafeInteger", { label }),
      section,
      ...(target ? { target } : {}),
    });
  }
}

function repairAliveFlag(
  draft: MutableDraft<GameState>,
  playerIndex: PlayerIndex,
  characterId: number,
) {
  const target = getCharacter(draft, characterId);
  if (!target) {
    return;
  }
  target.variables.alive = target.variables.health > 0 ? 1 : 0;
  if (
    target.variables.alive === 0 &&
    draft.players[playerIndex].activeCharacterId === target.id
  ) {
    const survivor = draft.players[playerIndex].characters.find(
      (ch) => ch && ch.id !== target.id && ch.variables.alive !== 0,
    );
    if (survivor) {
      draft.players[playerIndex].activeCharacterId = survivor.id;
    }
  }
}

function validateVarBounds(
  variables: Readonly<Record<string, number | undefined>>,
  varConfigs: Readonly<
    Record<
      string,
      {
        readonly initialValue: number;
        readonly lowerBound: number;
        readonly upperBound: number;
      }
    >
  >,
  formatLabel: (key: string) => string,
  applyClamp: (
    draft: MutableDraft<GameState>,
    key: string,
    clamped: number,
  ) => void,
  issues: ValidationIssue[],
  section: EditorSection,
  t: Translator,
  target?: ValidationIssueTarget,
) {
  Object.entries(variables).forEach(([key, value]) => {
    const label = formatLabel(key);
    validateSafeInteger(value, label, issues, section, t, target);
    const config = varConfigs[key];
    if (
      config &&
      typeof value === "number" &&
      Number.isSafeInteger(value) &&
      (value < config.lowerBound || value > config.upperBound)
    ) {
      const clamped = Math.min(
        config.upperBound,
        Math.max(config.lowerBound, value),
      );
      issues.push({
        message: t("val.varOutOfBounds", {
          label,
          min: config.lowerBound,
          max: config.upperBound,
        }),
        section,
        ...(target ? { target } : {}),
        repair: (draft) => applyClamp(draft, key, clamped),
      });
    }
  });
}

function validateConflictEntities(
  entities: readonly EntityState[],
  pool: readonly EntityState[],
  who: PlayerIndex,
  section: EditorSection,
  removeIds: (draft: MutableDraft<GameState>, ids: ReadonlySet<number>) => void,
  issues: ValidationIssue[],
  t: Translator,
  locale: Locale,
) {
  const conflictIds = new Set<number>();
  entities.forEach((entity) => {
    const conflict = entity.definition.conflictWith;
    if (!conflict) {
      return;
    }
    const conflicting = pool.filter(
      (other) =>
        other.id !== entity.id && conflict.ids.includes(other.definition.id),
    );
    if (conflicting.length > 0 && !conflictIds.has(entity.id)) {
      conflicting.forEach((other) => conflictIds.add(other.id));
      issues.push({
        message: t("val.conflictStatus", {
          who,
          name: getSafeName(entity.definition.id, locale),
        }),
        section,
        repair: (draft) => {
          const ids = new Set(conflicting.map((other) => other.id));
          removeIds(draft, ids);
        },
      });
    }
  });
}

function validateGlobalState(
  state: GameState,
  issues: ValidationIssue[],
  t: Translator,
) {
  const globalSection: EditorSection = { kind: "global" };
  const globalIntFields: readonly (readonly [number | undefined, string])[] = [
    [state.config.randomSeed, t("val.randomSeedLabel")],
    [state.iterators.random, t("val.randomIterLabel")],
    [state.iterators.id, t("val.nextIdLabel")],
    [state.roundNumber, t("val.roundNumberLabel")],
  ];
  globalIntFields.forEach(([value, label]) => {
    validateSafeInteger(value, label, issues, globalSection, t);
  });

  const isInitPhase =
    state.phase === "initHands" || state.phase === "initActives";
  const minRound = isInitPhase ? 0 : 1;
  const maxRound = Math.max(1, state.config.maxRoundsCount - 1);
  if (
    !Number.isSafeInteger(state.roundNumber) ||
    state.roundNumber < minRound ||
    state.roundNumber >= state.config.maxRoundsCount
  ) {
    const safeRound = Number.isSafeInteger(state.roundNumber)
      ? state.roundNumber
      : 1;
    const clampedRound = Math.min(Math.max(minRound, safeRound), maxRound);
    issues.push({
      message: t("val.roundOutOfRange"),
      section: globalSection,
      repair: (draft) => {
        draft.roundNumber = clampedRound;
      },
    });
  }

  if (!EDITABLE_PHASE_SET.has(state.phase)) {
    issues.push({
      message: t("val.unsupportedPhase", { phase: state.phase }),
      section: globalSection,
      repair: (draft) => {
        draft.phase = "action";
      },
    });
  }

  if (state.currentTurn !== 0 && state.currentTurn !== 1) {
    issues.push({
      message: t("val.invalidCurrentTurn"),
      section: globalSection,
      repair: (draft) => {
        draft.currentTurn = 0;
      },
    });
  }

  if (state.winner !== null) {
    issues.push({
      message: t("val.winnerMustBeNull"),
      section: globalSection,
      repair: (draft) => {
        draft.winner = null;
      },
    });
  }
}

function formatNamedId(id: number, locale: Locale): string {
  return `${getSafeName(id, locale)} (#${id})`;
}

function validateEntityVariables(
  entity: EntityState,
  listTarget: EntityListTarget,
  who: PlayerIndex,
  charContext: { readonly defId: number; readonly id: number } | null,
  issues: ValidationIssue[],
  section: EditorSection,
  t: Translator,
  locale: Locale,
) {
  const items: readonly (readonly [
    EntityState | AttachmentState,
    ValidationIssueTarget,
  ])[] = [
    [entity, { kind: "entity", listTarget, entityId: entity.id }],
    ...entity.attachments.map(
      (attachment): readonly [AttachmentState, ValidationIssueTarget] => [
        attachment,
        {
          kind: "attachment",
          entityId: entity.id,
          attachmentId: attachment.id,
        },
      ],
    ),
  ];

  items.forEach(([item, target]) => {
    validateVarBounds(
      item.variables,
      item.definition.varConfigs,
      (key) =>
        charContext
          ? t("val.charEntityVarLabel", {
              who,
              charDefId: formatNamedId(charContext.defId, locale),
              charId: charContext.id,
              defId: formatNamedId(item.definition.id, locale),
              id: item.id,
              key,
            })
          : t("val.entityVarLabel", {
              who,
              defId: formatNamedId(item.definition.id, locale),
              id: item.id,
              key,
            }),
      (draft, key, clamped) => {
        const node = walkGameStates(draft).find((candidate) => candidate.id === item.id);
        if (node) {
          (node.variables as Record<string, number>)[key] = clamped;
        }
      },
      issues,
      section,
      t,
      target,
    );
  });
}

function validatePlayerState(
  state: GameState,
  playerIndex: PlayerIndex,
  validDiceTypes: ReadonlySet<number>,
  validSkillIds: ReadonlySet<number>,
  validCharacterDefinitionIds: ReadonlySet<number>,
  issues: ValidationIssue[],
  t: Translator,
  locale: Locale,
) {
  const player = state.players[playerIndex];
  const infoSection: EditorSection = { kind: "playerInfo", who: playerIndex };
  const charSection0: EditorSection = {
    kind: "character",
    who: playerIndex,
    characterIndex: 0,
  };
  const characters = player.characters.filter((ch): ch is CharacterState =>
    Boolean(ch),
  );

  if (player.who !== playerIndex) {
    issues.push({
      message: t("val.playerWhoMismatch", { who: playerIndex }),
      section: infoSection,
      repair: (draft) => {
        draft.players[playerIndex].who = playerIndex;
      },
    });
  }

  if (player.characters.length !== 3 || player.characters.some((c) => !c)) {
    const missingIndex = player.characters.findIndex((c) => !c);
    const targetSlot =
      missingIndex >= 0 ? missingIndex : Math.min(2, player.characters.length);
    issues.push({
      message: t("val.characterCountInvalid", { who: playerIndex }),
      section: {
        kind: "character",
        who: playerIndex,
        characterIndex: targetSlot,
      },
    });
  }

  const isInitPhase =
    state.phase === "initHands" || state.phase === "initActives";
  const aliveChars = characters.filter((ch) => ch.variables.alive !== 0);
  if (characters.length > 0 && aliveChars.length === 0 && state.winner === null) {
    const firstSlotIndex = Math.max(
      0,
      player.characters.findIndex((ch) => Boolean(ch)),
    );
    const firstChar = characters[0];
    issues.push({
      message: t("val.zeroAliveCharacters", { who: playerIndex }),
      section: {
        kind: "character",
        who: playerIndex,
        characterIndex: firstSlotIndex,
      },
      repair: (draft) => {
        const target = getCharacter(draft, firstChar.id);
        if (!target) {
          return;
        }
        target.variables.health = Math.max(1, target.variables.health);
        target.variables.alive = 1;
        if (
          !draft.players[playerIndex].characters.some(
            (ch) =>
              ch &&
              ch.id === draft.players[playerIndex].activeCharacterId &&
              ch.variables.alive !== 0,
          )
        ) {
          draft.players[playerIndex].activeCharacterId = target.id;
        }
      },
    });
  }

  const activeChar = characters.find((ch) => ch.id === player.activeCharacterId);
  const allowZeroActive = isInitPhase && player.activeCharacterId === 0;
  if (
    !allowZeroActive &&
    (!activeChar || (activeChar.variables.alive === 0 && aliveChars.length > 0))
  ) {
    issues.push({
      message: t("val.activeCharacterMissing", { who: playerIndex }),
      section: charSection0,
      ...(aliveChars.length > 0
        ? {
            repair: (draft) => {
              draft.players[playerIndex].activeCharacterId = aliveChars[0].id;
            },
          }
        : {}),
    });
  }

  const capacityChecks: readonly (readonly [
    number,
    number,
    CapacityArea,
    EditorSection,
  ])[] = [
    [
      player.hands.length,
      state.config.maxHandsCount,
      "hands",
      { kind: "hands", who: playerIndex },
    ],
    [
      player.pile.length,
      state.config.maxPileCount,
      "pile",
      { kind: "pile", who: playerIndex },
    ],
    [
      player.supports.length,
      state.config.maxSupportsCount,
      "supports",
      { kind: "supports", who: playerIndex },
    ],
    [
      player.summons.length,
      state.config.maxSummonsCount,
      "summons",
      { kind: "summons", who: playerIndex },
    ],
    [
      player.dice.length,
      state.config.maxDiceCount,
      "dice",
      { kind: "dice", who: playerIndex },
    ],
  ];
  capacityChecks.forEach(([count, limit, area, section]) => {
    if (count > limit) {
      issues.push({
        message: t(CAPACITY_AREA_KEYS[area], { who: playerIndex }),
        section,
        repair: (draft) => {
          draft.players[playerIndex][area] = draft.players[playerIndex][
            area
          ].slice(0, Math.max(0, limit)) as never;
        },
      });
    }
  });

  if (!player.dice.every((dice) => validDiceTypes.has(dice))) {
    issues.push({
      message: t("val.invalidDice", { who: playerIndex }),
      section: { kind: "dice", who: playerIndex },
      repair: (draft) => {
        draft.players[playerIndex].dice = draft.players[
          playerIndex
        ].dice.filter((dice) => validDiceTypes.has(dice));
      },
    });
  }

  Array.from(player.roundSkillLog.entries()).forEach(
    ([definitionId, skillIds]) => {
      if (!validCharacterDefinitionIds.has(definitionId)) {
        issues.push({
          message: t("val.invalidRoundSkillChar", { who: playerIndex }),
          section: infoSection,
          repair: (draft) => {
            updateRoundSkillLog(draft.players[playerIndex], (next) => {
              next.delete(definitionId);
            });
          },
        });
      }
      if (!skillIds.every((skillId) => validSkillIds.has(skillId))) {
        issues.push({
          message: t("val.invalidRoundSkill", { who: playerIndex }),
          section: infoSection,
          repair: (draft) => {
            updateRoundSkillLog(draft.players[playerIndex], (next) => {
              const filtered = (next.get(definitionId) ?? []).filter((skillId) =>
                validSkillIds.has(skillId),
              );
              if (filtered.length > 0) {
                next.set(definitionId, filtered);
              } else {
                next.delete(definitionId);
              }
            });
          },
        });
      }
    },
  );

  const allCharacterEntities = characters.flatMap((ch) => ch.entities);

  player.characters.forEach((character, characterIndex) => {
    if (!character) {
      return;
    }
    const charSection: EditorSection = {
      kind: "character",
      who: playerIndex,
      characterIndex,
    };
    const charLabel = formatNamedId(character.definition.id, locale);

    validateVarBounds(
      character.variables,
      character.definition.varConfigs,
      (key) =>
        t("val.charVarLabel", {
          who: playerIndex,
          defId: charLabel,
          id: character.id,
          key,
        }),
      (draft, key, clamped) => {
        const target = getCharacter(draft, character.id);
        if (target) {
          (target.variables as Record<string, number>)[key] = clamped;
        }
      },
      issues,
      charSection,
      t,
    );

    if (!EDITABLE_AURA_SET.has(character.variables.aura)) {
      issues.push({
        message: t("val.invalidAura", {
          who: playerIndex,
          defId: charLabel,
        }),
        section: charSection,
        repair: (draft) => {
          const target = getCharacter(draft, character.id);
          if (target) {
            target.variables.aura = Aura.None;
          }
        },
      });
    }

    if (character.variables.alive !== 0 && character.variables.alive !== 1) {
      issues.push({
        message: t("val.invalidAliveFlag", {
          who: playerIndex,
          defId: charLabel,
        }),
        section: charSection,
        repair: (draft) => repairAliveFlag(draft, playerIndex, character.id),
      });
    } else if (
      (character.variables.health <= 0 && character.variables.alive === 1) ||
      (character.variables.health > 0 && character.variables.alive === 0)
    ) {
      issues.push({
        message: t("val.hpAliveMismatch", {
          who: playerIndex,
          defId: charLabel,
        }),
        section: charSection,
        repair: (draft) => repairAliveFlag(draft, playerIndex, character.id),
      });
    }

    validateConflictEntities(
      character.entities,
      character.entities.some((e) => e.definition.conflictWith?.crossCharacter)
        ? allCharacterEntities
        : character.entities,
      playerIndex,
      charSection,
      (draft, ids) => {
        draft.players[playerIndex].characters.forEach((ch) => {
          if (ch) {
            ch.entities = ch.entities.filter((e) => !ids.has(e.id));
          }
        });
      },
      issues,
      t,
      locale,
    );

    const charListTarget: EntityListTarget = {
      kind: "characterEntities",
      characterId: character.id,
    };
    character.entities.forEach((entity) => {
      validateEntityVariables(
        entity,
        charListTarget,
        playerIndex,
        { defId: character.definition.id, id: character.id },
        issues,
        charSection,
        t,
        locale,
      );
    });
  });

  const playerAreas: readonly (readonly [
    "combatStatuses" | "supports" | "summons" | "hands" | "pile",
    EditorSection,
    EntityListTarget,
    readonly EntityState[],
  ])[] = [
    [
      "combatStatuses",
      { kind: "combatStatuses", who: playerIndex },
      { kind: "area", who: playerIndex, area: "combatStatuses" },
      player.combatStatuses,
    ],
    [
      "supports",
      { kind: "supports", who: playerIndex },
      { kind: "area", who: playerIndex, area: "supports" },
      player.supports,
    ],
    [
      "summons",
      { kind: "summons", who: playerIndex },
      { kind: "area", who: playerIndex, area: "summons" },
      player.summons,
    ],
    [
      "hands",
      { kind: "hands", who: playerIndex },
      { kind: "collection", who: playerIndex, area: "hands" },
      player.hands,
    ],
    [
      "pile",
      { kind: "pile", who: playerIndex },
      { kind: "collection", who: playerIndex, area: "pile" },
      player.pile,
    ],
  ];
  playerAreas.forEach(([areaKey, section, listTarget, entities]) => {
    if (areaKey === "combatStatuses" || areaKey === "supports" || areaKey === "summons") {
      validateConflictEntities(
        entities,
        entities,
        playerIndex,
        section,
        (draft, ids) => {
          draft.players[playerIndex][areaKey] = draft.players[playerIndex][
            areaKey
          ].filter((e) => !ids.has(e.id));
        },
        issues,
        t,
        locale,
      );
    }
    entities.forEach((entity) => {
      validateEntityVariables(
        entity,
        listTarget,
        playerIndex,
        null,
        issues,
        section,
        t,
        locale,
      );
    });
  });
}

export function validateGameState(
  state: GameState,
  catalog: EditorCatalog,
  t: Translator,
  locale: Locale = "zh-CN",
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const validDiceTypes = new Set<number>(DICE_OPTIONS);
  const validSkillIds = new Set(
    catalog.allInitiativeSkills.map((skill) => skill.id),
  );
  const validCharacterDefinitionIds = new Set(
    catalog.characters.map((character) => character.id),
  );

  validateGlobalState(state, issues, t);

  ([0, 1] as const).forEach((playerIndex) => {
    validatePlayerState(
      state,
      playerIndex,
      validDiceTypes,
      validSkillIds,
      validCharacterDefinitionIds,
      issues,
      t,
      locale,
    );
  });

  const allStates = walkGameStates(state, { includeRemoved: true });
  const allIds = allStates.map((item) => item.id);
  const uniqueIds = new Set(allIds);
  if (uniqueIds.size !== allIds.length) {
    issues.push({
      message: t("val.duplicateIds"),
      section: { kind: "global" },
      repair: (draft) => {
        const seen = new Set<number>();
        walkGameStates(draft, { includeRemoved: true }).forEach((item) => {
          if (seen.has(item.id)) {
            (item as { id: number }).id = allocateNextId(draft);
          }
          seen.add(item.id);
        });
      },
    });
  }

  const minExistingId = allStates.reduce(
    (min, item) => Math.min(min, item.id),
    Number.POSITIVE_INFINITY,
  );
  if (
    allStates.length > 0 &&
    (uniqueIds.has(state.iterators.id) || state.iterators.id >= minExistingId)
  ) {
    issues.push({
      message: t("val.iteratorsIdCollision"),
      section: { kind: "global" },
      repair: (draft) => {
        const minId = walkGameStates(draft, { includeRemoved: true }).reduce(
          (min, item) => Math.min(min, item.id),
          0,
        );
        draft.iterators.id = minId - 1;
      },
    });
  }

  state.extensions.forEach((extension) => {
    validateEditableSchemaValue(
      parseEditableSchema(extension.definition.schema),
      extension.state,
      extension.definition.id,
      "",
      issues,
      t,
    );
  });

  return issues;
}

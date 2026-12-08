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

import type { EntityState, GameState } from "@gi-tcg/core";
import type { ExpressiveJSONSchema } from "ya-json-schema-types";
import type { I18nKey } from "../i18n";
import { AURA_OPTIONS, DICE_OPTIONS, type EditableAura } from "./constants";
import type {
  EditorCatalog,
  EditorSection,
  PlayerIndex,
  SafeIntegerTarget,
  ValidationIssue,
} from "./types";

function pushSimpleIssue(
  issues: ValidationIssue[],
  key: I18nKey,
  params?: Readonly<Record<string, string | number>>,
  section?: EditorSection,
) {
  issues.push({
    message: { kind: "simple", key, params },
    section,
  });
}

function collectEntityIds(entity: EntityState, ids: number[]) {
  ids.push(entity.id);
  for (const attachment of entity.attachments) {
    ids.push(attachment.id);
  }
}

function validateSafeInteger(
  value: number | undefined,
  target: SafeIntegerTarget,
  issues: ValidationIssue[],
  section?: EditorSection,
) {
  if (!Number.isSafeInteger(value)) {
    issues.push({
      message: { kind: "notSafeInteger", target },
      section,
    });
  }
}

function validateExtensionValue(
  schema: ExpressiveJSONSchema,
  value: unknown,
  extensionId: number,
  path: string,
  issues: ValidationIssue[],
) {
  if (!schema || typeof schema !== "object") {
    return;
  }
  const section: EditorSection = { kind: "global" };
  if (schema.type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      issues.push({
        message: {
          kind: "extensionType",
          extensionId,
          path,
          expected: "object",
        },
        section,
      });
      return;
    }
    const properties = schema.properties as Record<string, unknown> | undefined;
    if (!properties) {
      return;
    }
    for (const [key, childSchema] of Object.entries(properties)) {
      validateExtensionValue(
        childSchema as ExpressiveJSONSchema,
        (value as Record<string, unknown>)[key],
        extensionId,
        path ? `${path}.${key}` : key,
        issues,
      );
    }
    return;
  }
  if (schema.type === "array") {
    if (!Array.isArray(value)) {
      issues.push({
        message: {
          kind: "extensionType",
          extensionId,
          path,
          expected: "array",
        },
        section,
      });
      return;
    }
    if (Array.isArray(schema.prefixItems)) {
      for (const [index, childSchema] of schema.prefixItems.entries()) {
        validateExtensionValue(
          childSchema,
          value[index],
          extensionId,
          `${path}[${index}]`,
          issues,
        );
      }
      return;
    }
    const items = schema.items as ExpressiveJSONSchema | undefined;
    if (!items) {
      return;
    }
    value.forEach((child, index) => {
      validateExtensionValue(
        items,
        child,
        extensionId,
        `${path}[${index}]`,
        issues,
      );
    });
    return;
  }
  if (schema.type === "number") {
    if (typeof value !== "number" || Number.isNaN(value)) {
      issues.push({
        message: {
          kind: "extensionType",
          extensionId,
          path,
          expected: "number",
        },
        section,
      });
    }
    return;
  }
  if (schema.type === "boolean" && typeof value !== "boolean") {
    issues.push({
      message: {
        kind: "extensionType",
        extensionId,
        path,
        expected: "boolean",
      },
      section,
    });
  }
}

function validateGlobalState(state: GameState, issues: ValidationIssue[]) {
  const globalSection: EditorSection = { kind: "global" };
  validateSafeInteger(
    state.config.randomSeed,
    { kind: "global", labelKey: "val.randomSeedLabel" },
    issues,
    globalSection,
  );
  validateSafeInteger(
    state.iterators.random,
    { kind: "global", labelKey: "val.randomIterLabel" },
    issues,
    globalSection,
  );
  validateSafeInteger(
    state.iterators.id,
    { kind: "global", labelKey: "val.nextIdLabel" },
    issues,
    globalSection,
  );
  validateSafeInteger(
    state.roundNumber,
    { kind: "global", labelKey: "val.roundNumberLabel" },
    issues,
    globalSection,
  );
  if (
    state.roundNumber <= 0 ||
    state.roundNumber >= state.config.maxRoundsCount
  ) {
    pushSimpleIssue(issues, "val.roundOutOfRange", undefined, globalSection);
  }
  if (
    state.phase === "initActives" ||
    state.phase === "initHands" ||
    state.phase === "gameEnd"
  ) {
    pushSimpleIssue(
      issues,
      "val.unsupportedPhase",
      { phase: state.phase },
      globalSection,
    );
  }
  if (state.currentTurn !== 0 && state.currentTurn !== 1) {
    pushSimpleIssue(issues, "val.invalidCurrentTurn", undefined, globalSection);
  }
  if (state.winner !== null) {
    pushSimpleIssue(issues, "val.winnerMustBeNull", undefined, globalSection);
  }
}

function validateEntityVariables(
  entity: EntityState,
  createTarget: (key: string) => SafeIntegerTarget,
  issues: ValidationIssue[],
  section: EditorSection,
) {
  for (const [key, value] of Object.entries(entity.variables)) {
    validateSafeInteger(value, createTarget(key), issues, section);
  }
}

function validatePlayerState(
  state: GameState,
  playerIndex: PlayerIndex,
  validDiceTypes: ReadonlySet<number>,
  validSkillIds: ReadonlySet<number>,
  validCharacterDefinitionIds: ReadonlySet<number>,
  allIds: number[],
  issues: ValidationIssue[],
) {
  const player = state.players[playerIndex];
  const infoSection: EditorSection = { kind: "playerInfo", who: playerIndex };
  const characters = player.characters.filter((character) =>
    Boolean(character),
  );

  if (player.who !== playerIndex) {
    pushSimpleIssue(
      issues,
      "val.playerWhoMismatch",
      { who: playerIndex },
      infoSection,
    );
  }
  if (characters.length !== 3) {
    pushSimpleIssue(
      issues,
      "val.characterCountInvalid",
      { who: playerIndex },
      { kind: "character", who: playerIndex, characterIndex: 0 },
    );
  }
  if (
    !characters.some((character) => character.id === player.activeCharacterId)
  ) {
    pushSimpleIssue(
      issues,
      "val.activeCharacterMissing",
      { who: playerIndex },
      { kind: "character", who: playerIndex, characterIndex: 0 },
    );
  }
  if (player.hands.length > state.config.maxHandsCount) {
    pushSimpleIssue(
      issues,
      "val.handsLimitExceeded",
      { who: playerIndex },
      { kind: "hands", who: playerIndex },
    );
  }
  if (player.pile.length > state.config.maxPileCount) {
    pushSimpleIssue(
      issues,
      "val.pileLimitExceeded",
      { who: playerIndex },
      { kind: "pile", who: playerIndex },
    );
  }
  if (player.supports.length > state.config.maxSupportsCount) {
    pushSimpleIssue(
      issues,
      "val.supportsLimitExceeded",
      { who: playerIndex },
      { kind: "supports", who: playerIndex },
    );
  }
  if (player.summons.length > state.config.maxSummonsCount) {
    pushSimpleIssue(
      issues,
      "val.summonsLimitExceeded",
      { who: playerIndex },
      { kind: "summons", who: playerIndex },
    );
  }
  if (player.dice.length > state.config.maxDiceCount) {
    pushSimpleIssue(
      issues,
      "val.diceLimitExceeded",
      { who: playerIndex },
      { kind: "dice", who: playerIndex },
    );
  }
  for (const dice of player.dice) {
    if (!validDiceTypes.has(dice)) {
      pushSimpleIssue(
        issues,
        "val.invalidDice",
        { who: playerIndex },
        { kind: "dice", who: playerIndex },
      );
    }
  }
  for (const [definitionId, skillIds] of player.roundSkillLog.entries()) {
    if (!validCharacterDefinitionIds.has(definitionId)) {
      pushSimpleIssue(
        issues,
        "val.invalidRoundSkillChar",
        { who: playerIndex },
        infoSection,
      );
    }
    for (const skillId of skillIds) {
      if (!validSkillIds.has(skillId)) {
        pushSimpleIssue(
          issues,
          "val.invalidRoundSkill",
          { who: playerIndex },
          infoSection,
        );
      }
    }
  }

  for (const [characterIndex, character] of player.characters.entries()) {
    if (!character) {
      continue;
    }
    const charSection: EditorSection = {
      kind: "character",
      who: playerIndex,
      characterIndex,
    };
    allIds.push(character.id);
    for (const [key, value] of Object.entries(character.variables)) {
      validateSafeInteger(
        value,
        {
          kind: "characterVariable",
          who: playerIndex,
          defId: character.definition.id,
          id: character.id,
          key,
        },
        issues,
        charSection,
      );
    }
    if (!AURA_OPTIONS.includes(character.variables.aura as EditableAura)) {
      pushSimpleIssue(
        issues,
        "val.invalidAura",
        { who: playerIndex, defId: character.definition.id },
        charSection,
      );
    }
    for (const entity of character.entities) {
      collectEntityIds(entity, allIds);
      validateEntityVariables(
        entity,
        (key) => ({
          kind: "characterEntityVariable",
          who: playerIndex,
          charDefId: character.definition.id,
          charId: character.id,
          defId: entity.definition.id,
          id: entity.id,
          key,
        }),
        issues,
        charSection,
      );
    }
  }

  const playerAreas: readonly [EditorSection, readonly EntityState[]][] = [
    [{ kind: "combatStatuses", who: playerIndex }, player.combatStatuses],
    [{ kind: "supports", who: playerIndex }, player.supports],
    [{ kind: "summons", who: playerIndex }, player.summons],
    [{ kind: "hands", who: playerIndex }, player.hands],
    [{ kind: "pile", who: playerIndex }, player.pile],
  ];
  for (const [section, entities] of playerAreas) {
    for (const entity of entities) {
      collectEntityIds(entity, allIds);
      validateEntityVariables(
        entity,
        (key) => ({
          kind: "areaEntityVariable",
          who: playerIndex,
          defId: entity.definition.id,
          id: entity.id,
          key,
        }),
        issues,
        section,
      );
    }
  }
}

export function validateGameState(
  state: GameState,
  catalog: EditorCatalog,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const validDiceTypes = new Set<number>(DICE_OPTIONS);
  const validSkillIds = new Set(
    catalog.allInitiativeSkills.map((skill) => skill.id),
  );
  const validCharacterDefinitionIds = new Set(
    catalog.characters.map((character) => character.id),
  );

  validateGlobalState(state, issues);

  const allIds: number[] = [];
  for (const playerIndex of [0, 1] as const) {
    validatePlayerState(
      state,
      playerIndex,
      validDiceTypes,
      validSkillIds,
      validCharacterDefinitionIds,
      allIds,
      issues,
    );
  }

  if (new Set(allIds).size !== allIds.length) {
    pushSimpleIssue(issues, "val.duplicateIds", undefined, { kind: "global" });
  }

  for (const extension of state.extensions) {
    validateExtensionValue(
      extension.definition.schema as ExpressiveJSONSchema,
      extension.state,
      extension.definition.id,
      "",
      issues,
    );
  }

  return issues;
}

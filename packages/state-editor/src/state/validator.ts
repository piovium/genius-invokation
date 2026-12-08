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
import { Aura } from "@gi-tcg/typings";
import type { ExpressiveJSONSchema } from "ya-json-schema-types";
import type { I18nKey } from "../i18n";
import type { EditorCommand } from "./commands";
import { AURA_OPTIONS, DICE_OPTIONS, type EditableAura } from "./constants";
import { walkGameStates } from "./lookup";
import type {
  EditorCatalog,
  EditorSection,
  PlayerIndex,
  SafeIntegerTarget,
  ValidatedGameState,
  Validation,
  ValidationIssue,
} from "./types";

function pushSimpleIssue(
  issues: ValidationIssue[],
  key: I18nKey,
  params?: Readonly<Record<string, string | number>>,
  section?: EditorSection,
  repair?: EditorCommand,
) {
  issues.push({
    message: { kind: "simple", key, params },
    section,
    repair,
  });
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

function pushExtensionTypeIssue(
  issues: ValidationIssue[],
  extensionId: number,
  path: string,
  expected: "object" | "array" | "number" | "boolean",
) {
  issues.push({
    message: {
      kind: "extensionType",
      extensionId,
      path,
      expected,
    },
    section: { kind: "global" },
  });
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
  if (schema.type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      pushExtensionTypeIssue(issues, extensionId, path, "object");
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
      pushExtensionTypeIssue(issues, extensionId, path, "array");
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
      pushExtensionTypeIssue(issues, extensionId, path, "number");
    }
    return;
  }
  if (schema.type === "boolean" && typeof value !== "boolean") {
    pushExtensionTypeIssue(issues, extensionId, path, "boolean");
  }
}

function validateGlobalState(state: GameState, issues: ValidationIssue[]) {
  const globalSection: EditorSection = { kind: "global" };
  const globalIntFields: readonly (readonly [number | undefined, I18nKey])[] = [
    [state.config.randomSeed, "val.randomSeedLabel"],
    [state.iterators.random, "val.randomIterLabel"],
    [state.iterators.id, "val.nextIdLabel"],
    [state.roundNumber, "val.roundNumberLabel"],
  ];
  for (const [value, labelKey] of globalIntFields) {
    validateSafeInteger(
      value,
      { kind: "global", labelKey },
      issues,
      globalSection,
    );
  }
  if (
    state.roundNumber <= 0 ||
    state.roundNumber >= state.config.maxRoundsCount
  ) {
    const safeRound = Number.isSafeInteger(state.roundNumber)
      ? state.roundNumber
      : 1;
    pushSimpleIssue(issues, "val.roundOutOfRange", undefined, globalSection, {
      type: "setRoundNumber",
      roundNumber: Math.min(
        Math.max(1, safeRound),
        Math.max(1, state.config.maxRoundsCount - 1),
      ),
    });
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
      { type: "setPhase", phase: "action" },
    );
  }
  if (state.currentTurn !== 0 && state.currentTurn !== 1) {
    pushSimpleIssue(issues, "val.invalidCurrentTurn", undefined, globalSection, {
      type: "setCurrentTurn",
      who: 0,
    });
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
      characters.length > 0
        ? {
            type: "setActiveCharacter",
            who: playerIndex,
            characterId: characters[0].id,
          }
        : undefined,
    );
  }
  const capacityChecks: readonly (readonly [
    number,
    number,
    I18nKey,
    EditorSection,
  ])[] = [
    [
      player.hands.length,
      state.config.maxHandsCount,
      "val.handsLimitExceeded",
      { kind: "hands", who: playerIndex },
    ],
    [
      player.pile.length,
      state.config.maxPileCount,
      "val.pileLimitExceeded",
      { kind: "pile", who: playerIndex },
    ],
    [
      player.supports.length,
      state.config.maxSupportsCount,
      "val.supportsLimitExceeded",
      { kind: "supports", who: playerIndex },
    ],
    [
      player.summons.length,
      state.config.maxSummonsCount,
      "val.summonsLimitExceeded",
      { kind: "summons", who: playerIndex },
    ],
    [
      player.dice.length,
      state.config.maxDiceCount,
      "val.diceLimitExceeded",
      { kind: "dice", who: playerIndex },
    ],
  ];
  for (const [count, limit, key, section] of capacityChecks) {
    if (count > limit) {
      pushSimpleIssue(issues, key, { who: playerIndex }, section);
    }
  }
  if (!new Set(player.dice).isSubsetOf(validDiceTypes)) {
    pushSimpleIssue(
      issues,
      "val.invalidDice",
      { who: playerIndex },
      { kind: "dice", who: playerIndex },
    );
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
    if (!new Set(skillIds).isSubsetOf(validSkillIds)) {
      pushSimpleIssue(
        issues,
        "val.invalidRoundSkill",
        { who: playerIndex },
        infoSection,
      );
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
        {
          type: "setCharacterAura",
          characterId: character.id,
          aura: Aura.None,
        },
      );
    }
    for (const entity of character.entities) {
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

export function validateState(
  state: GameState,
  catalog: EditorCatalog,
): Validation<ValidationIssue, ValidatedGameState> {
  const issues: ValidationIssue[] = [];
  const validDiceTypes = new Set<number>(DICE_OPTIONS);
  const validSkillIds = new Set(
    catalog.allInitiativeSkills.map((skill) => skill.id),
  );
  const validCharacterDefinitionIds = new Set(
    catalog.characters.map((character) => character.id),
  );

  validateGlobalState(state, issues);

  for (const playerIndex of [0, 1] as const) {
    validatePlayerState(
      state,
      playerIndex,
      validDiceTypes,
      validSkillIds,
      validCharacterDefinitionIds,
      issues,
    );
  }

  const allIds = walkGameStates(state)
    .map((item) => item.id)
    .toArray();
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

  return issues.length === 0
    ? { ok: true, value: state as ValidatedGameState }
    : { ok: false, errors: issues };
}

export function validateGameState(
  state: GameState,
  catalog: EditorCatalog,
): readonly ValidationIssue[] {
  const result = validateState(state, catalog);
  return result.ok ? [] : result.errors;
}

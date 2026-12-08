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
import { createTranslator, type Locale, type Translator } from "../i18n";
import { AURA_OPTIONS, DICE_OPTIONS, type EditableAura } from "./constants";
import type {
  EditorCatalog,
  EditorSection,
  PlayerIndex,
  ValidationIssue,
} from "./types";

function pushIssue(
  issues: ValidationIssue[],
  message: string,
  section?: EditorSection,
) {
  issues.push({ message, section });
}

function collectEntityIds(entity: EntityState, ids: number[]) {
  ids.push(entity.id);
  for (const attachment of entity.attachments) {
    ids.push(attachment.id);
  }
}

function validateSafeInteger(
  value: number | undefined,
  label: string,
  issues: ValidationIssue[],
  t: Translator,
  section?: EditorSection,
) {
  if (!Number.isSafeInteger(value)) {
    pushIssue(issues, t("val.notSafeInteger", { label }), section);
  }
}

function validateExtensionValue(
  schema: ExpressiveJSONSchema,
  value: unknown,
  label: string,
  issues: ValidationIssue[],
  t: Translator,
) {
  if (!schema || typeof schema !== "object") {
    return;
  }
  const section: EditorSection = { kind: "global" };
  if (schema.type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      pushIssue(issues, t("val.extMustBeObject", { label }), section);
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
        `${label}.${key}`,
        issues,
        t,
      );
    }
    return;
  }
  if (schema.type === "array") {
    if (!Array.isArray(value)) {
      pushIssue(issues, t("val.extMustBeArray", { label }), section);
      return;
    }
    if (Array.isArray(schema.prefixItems)) {
      for (const [index, childSchema] of schema.prefixItems.entries()) {
        validateExtensionValue(
          childSchema,
          value[index],
          `${label}[${index}]`,
          issues,
          t,
        );
      }
      return;
    }
    const items = schema.items as ExpressiveJSONSchema | undefined;
    if (!items) {
      return;
    }
    value.forEach((child, index) => {
      validateExtensionValue(items, child, `${label}[${index}]`, issues, t);
    });
    return;
  }
  if (schema.type === "number") {
    if (typeof value !== "number" || Number.isNaN(value)) {
      pushIssue(issues, t("val.extMustBeNumber", { label }), section);
    }
    return;
  }
  if (schema.type === "boolean" && typeof value !== "boolean") {
    pushIssue(issues, t("val.extMustBeBoolean", { label }), section);
  }
}

function validateGlobalState(
  state: GameState,
  issues: ValidationIssue[],
  t: Translator,
) {
  const globalSection: EditorSection = { kind: "global" };
  validateSafeInteger(
    state.config.randomSeed,
    t("val.randomSeedLabel"),
    issues,
    t,
    globalSection,
  );
  validateSafeInteger(
    state.iterators.random,
    t("val.randomIterLabel"),
    issues,
    t,
    globalSection,
  );
  validateSafeInteger(
    state.iterators.id,
    t("val.nextIdLabel"),
    issues,
    t,
    globalSection,
  );
  validateSafeInteger(
    state.roundNumber,
    t("val.roundNumberLabel"),
    issues,
    t,
    globalSection,
  );
  if (
    state.roundNumber <= 0 ||
    state.roundNumber >= state.config.maxRoundsCount
  ) {
    pushIssue(issues, t("val.roundOutOfRange"), globalSection);
  }
  if (
    state.phase === "initActives" ||
    state.phase === "initHands" ||
    state.phase === "gameEnd"
  ) {
    pushIssue(
      issues,
      t("val.unsupportedPhase", { phase: state.phase }),
      globalSection,
    );
  }
  if (state.currentTurn !== 0 && state.currentTurn !== 1) {
    pushIssue(issues, t("val.invalidCurrentTurn"), globalSection);
  }
  if (state.winner !== null) {
    pushIssue(issues, t("val.winnerMustBeNull"), globalSection);
  }
}

function validateEntityVariables(
  entity: EntityState,
  labelFn: (key: string) => string,
  issues: ValidationIssue[],
  t: Translator,
  section: EditorSection,
) {
  for (const [key, value] of Object.entries(entity.variables)) {
    validateSafeInteger(value, labelFn(key), issues, t, section);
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
  t: Translator,
) {
  const player = state.players[playerIndex];
  const infoSection: EditorSection = { kind: "playerInfo", who: playerIndex };
  const characters = player.characters.filter((character) =>
    Boolean(character),
  );

  if (player.who !== playerIndex) {
    pushIssue(
      issues,
      t("val.playerWhoMismatch", { who: playerIndex }),
      infoSection,
    );
  }
  if (characters.length !== 3) {
    pushIssue(
      issues,
      t("val.characterCountInvalid", { who: playerIndex }),
      { kind: "character", who: playerIndex, characterIndex: 0 },
    );
  }
  if (
    !characters.some((character) => character.id === player.activeCharacterId)
  ) {
    pushIssue(
      issues,
      t("val.activeCharacterMissing", { who: playerIndex }),
      { kind: "character", who: playerIndex, characterIndex: 0 },
    );
  }
  if (player.hands.length > state.config.maxHandsCount) {
    pushIssue(issues, t("val.handsLimitExceeded", { who: playerIndex }), {
      kind: "hands",
      who: playerIndex,
    });
  }
  if (player.pile.length > state.config.maxPileCount) {
    pushIssue(issues, t("val.pileLimitExceeded", { who: playerIndex }), {
      kind: "pile",
      who: playerIndex,
    });
  }
  if (player.supports.length > state.config.maxSupportsCount) {
    pushIssue(issues, t("val.supportsLimitExceeded", { who: playerIndex }), {
      kind: "supports",
      who: playerIndex,
    });
  }
  if (player.summons.length > state.config.maxSummonsCount) {
    pushIssue(issues, t("val.summonsLimitExceeded", { who: playerIndex }), {
      kind: "summons",
      who: playerIndex,
    });
  }
  if (player.dice.length > state.config.maxDiceCount) {
    pushIssue(issues, t("val.diceLimitExceeded", { who: playerIndex }), {
      kind: "dice",
      who: playerIndex,
    });
  }
  for (const dice of player.dice) {
    if (!validDiceTypes.has(dice)) {
      pushIssue(issues, t("val.invalidDice", { who: playerIndex }), {
        kind: "dice",
        who: playerIndex,
      });
    }
  }
  for (const [definitionId, skillIds] of player.roundSkillLog.entries()) {
    if (!validCharacterDefinitionIds.has(definitionId)) {
      pushIssue(
        issues,
        t("val.invalidRoundSkillChar", { who: playerIndex }),
        infoSection,
      );
    }
    for (const skillId of skillIds) {
      if (!validSkillIds.has(skillId)) {
        pushIssue(
          issues,
          t("val.invalidRoundSkill", { who: playerIndex }),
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
        t("val.charVarLabel", {
          who: playerIndex,
          defId: character.definition.id,
          id: character.id,
          key,
        }),
        issues,
        t,
        charSection,
      );
    }
    if (!AURA_OPTIONS.includes(character.variables.aura as EditableAura)) {
      pushIssue(
        issues,
        t("val.invalidAura", {
          who: playerIndex,
          defId: character.definition.id,
        }),
        charSection,
      );
    }
    for (const entity of character.entities) {
      collectEntityIds(entity, allIds);
      validateEntityVariables(
        entity,
        (key) =>
          t("val.charEntityVarLabel", {
            who: playerIndex,
            charDefId: character.definition.id,
            charId: character.id,
            defId: entity.definition.id,
            id: entity.id,
            key,
          }),
        issues,
        t,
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
        (key) =>
          t("val.entityVarLabel", {
            who: playerIndex,
            defId: entity.definition.id,
            id: entity.id,
            key,
          }),
        issues,
        t,
        section,
      );
    }
  }
}

export function validateGameState(
  state: GameState,
  catalog: EditorCatalog,
  locale: Locale = "zh-CN",
): ValidationIssue[] {
  const t = createTranslator(locale);
  const issues: ValidationIssue[] = [];
  const validDiceTypes = new Set<number>(DICE_OPTIONS);
  const validSkillIds = new Set(
    catalog.allInitiativeSkills.map((skill) => skill.id),
  );
  const validCharacterDefinitionIds = new Set(
    catalog.characters.map((character) => character.id),
  );

  validateGlobalState(state, issues, t);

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
      t,
    );
  }

  if (new Set(allIds).size !== allIds.length) {
    pushIssue(issues, t("val.duplicateIds"), { kind: "global" });
  }

  for (const extension of state.extensions) {
    validateExtensionValue(
      extension.definition.schema as ExpressiveJSONSchema,
      extension.state,
      t("val.extPrefix", { id: extension.definition.id }),
      issues,
      t,
    );
  }

  return issues;
}

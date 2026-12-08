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

import type { AttachmentState, EntityState, GameState } from "@gi-tcg/core";
import { Aura } from "@gi-tcg/typings";
import type { GlobalSafeIntegerLabelKey, SimpleValidationMessage } from "../i18n";
import type { EditorCommand } from "./commands";
import { DICE_OPTIONS, isEditableAura, isEditablePhase } from "./constants";
import { walkEntityTree, walkGameStates } from "./lookup";
import { parseEditableSchema, validateEditableSchemaValue } from "./schema";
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
  message: SimpleValidationMessage,
  section?: EditorSection,
  repair?: EditorCommand,
) {
  issues.push({
    message,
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

function validateGlobalState(state: GameState, issues: ValidationIssue[]) {
  const globalSection: EditorSection = { kind: "global" };
  const globalIntFields: readonly (readonly [
    number | undefined,
    GlobalSafeIntegerLabelKey,
  ])[] = [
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
    pushSimpleIssue(
      issues,
      { kind: "simple", key: "val.roundOutOfRange" },
      globalSection,
      {
        type: "setRoundNumber",
        roundNumber: Math.min(
          Math.max(1, safeRound),
          Math.max(1, state.config.maxRoundsCount - 1),
        ),
      },
    );
  }
  if (!isEditablePhase(state.phase)) {
    pushSimpleIssue(
      issues,
      {
        kind: "simple",
        key: "val.unsupportedPhase",
        params: { phase: state.phase },
      },
      globalSection,
      { type: "setPhase", phase: "action" },
    );
  }
  if (state.currentTurn !== 0 && state.currentTurn !== 1) {
    pushSimpleIssue(
      issues,
      { kind: "simple", key: "val.invalidCurrentTurn" },
      globalSection,
      {
        type: "setCurrentTurn",
        who: 0,
      },
    );
  }
  if (state.winner !== null) {
    pushSimpleIssue(
      issues,
      { kind: "simple", key: "val.winnerMustBeNull" },
      globalSection,
    );
  }
}

function validateEntityVariables(
  entity: EntityState,
  createTarget: (
    item: EntityState | AttachmentState,
    key: string,
  ) => SafeIntegerTarget,
  issues: ValidationIssue[],
  section: EditorSection,
) {
  for (const item of walkEntityTree(entity)) {
    for (const [key, value] of Object.entries(item.variables)) {
      validateSafeInteger(value, createTarget(item, key), issues, section);
    }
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
      {
        kind: "simple",
        key: "val.playerWhoMismatch",
        params: { who: playerIndex },
      },
      infoSection,
    );
  }
  if (characters.length !== 3) {
    pushSimpleIssue(
      issues,
      {
        kind: "simple",
        key: "val.characterCountInvalid",
        params: { who: playerIndex },
      },
      { kind: "character", who: playerIndex, characterIndex: 0 },
    );
  }
  if (
    !characters.some((character) => character.id === player.activeCharacterId)
  ) {
    pushSimpleIssue(
      issues,
      {
        kind: "simple",
        key: "val.activeCharacterMissing",
        params: { who: playerIndex },
      },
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
  const capacityChecks = [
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
  ] as const;
  for (const [count, limit, key, section] of capacityChecks) {
    if (count > limit) {
      pushSimpleIssue(
        issues,
        { kind: "simple", key, params: { who: playerIndex } },
        section,
      );
    }
  }
  if (!new Set(player.dice).isSubsetOf(validDiceTypes)) {
    pushSimpleIssue(
      issues,
      { kind: "simple", key: "val.invalidDice", params: { who: playerIndex } },
      { kind: "dice", who: playerIndex },
    );
  }
  for (const [definitionId, skillIds] of player.roundSkillLog.entries()) {
    if (!validCharacterDefinitionIds.has(definitionId)) {
      pushSimpleIssue(
        issues,
        {
          kind: "simple",
          key: "val.invalidRoundSkillChar",
          params: { who: playerIndex },
        },
        infoSection,
      );
    }
    if (!new Set(skillIds).isSubsetOf(validSkillIds)) {
      pushSimpleIssue(
        issues,
        {
          kind: "simple",
          key: "val.invalidRoundSkill",
          params: { who: playerIndex },
        },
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
    if (!isEditableAura(character.variables.aura)) {
      pushSimpleIssue(
        issues,
        {
          kind: "simple",
          key: "val.invalidAura",
          params: { who: playerIndex, defId: character.definition.id },
        },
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
        (item, key) => ({
          kind: "characterEntityVariable",
          who: playerIndex,
          charDefId: character.definition.id,
          charId: character.id,
          defId: item.definition.id,
          id: item.id,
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
        (item, key) => ({
          kind: "areaEntityVariable",
          who: playerIndex,
          defId: item.definition.id,
          id: item.id,
          key,
        }),
        issues,
        section,
      );
    }
  }
}

/** Validate a {@link GameState} completely against editor invariants and mint {@link ValidatedGameState} on success. */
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
    pushSimpleIssue(
      issues,
      { kind: "simple", key: "val.duplicateIds" },
      { kind: "global" },
    );
  }

  for (const extension of state.extensions) {
    validateEditableSchemaValue(
      parseEditableSchema(extension.definition.schema),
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

/** Return the list of validation diagnostics for `state` (empty when valid). */
export function validateGameState(
  state: GameState,
  catalog: EditorCatalog,
): readonly ValidationIssue[] {
  const result = validateState(state, catalog);
  return result.ok ? [] : result.errors;
}

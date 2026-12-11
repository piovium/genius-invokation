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
  CharacterState,
  EntityState,
  GameState,
} from "@gi-tcg/core";
import { Aura } from "@gi-tcg/typings";
import type { I18nKey, Locale, Translator } from "../i18n";
import { getSafeName } from "./catalog";
import {
  DICE_OPTIONS,
  EDITABLE_AURA_SET,
  EDITABLE_PHASE_SET,
} from "./constants";
import { allocateNextId, updateRoundSkillLog, walkGameStates } from "./ops";
import type {
  CapacityArea,
  EditorCatalog,
  EditorSection,
  MutableDraft,
  PlayerIndex,
  ValidationIssue,
} from "./types";

const CAPACITY_AREA_KEYS = {
  hands: "val.handsLimitExceeded",
  pile: "val.pileLimitExceeded",
  supports: "val.supportsLimitExceeded",
  summons: "val.summonsLimitExceeded",
  dice: "val.diceLimitExceeded",
} as const satisfies Record<CapacityArea, I18nKey>;

function clampVariables(
  variables: Record<string, number | undefined>,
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
) {
  Object.entries(variables).forEach(([key, value]) => {
    const config = varConfigs[key];
    if (!config) {
      return;
    }
    const safe =
      typeof value === "number" && Number.isSafeInteger(value)
        ? value
        : config.initialValue;
    variables[key] = Math.min(
      config.upperBound,
      Math.max(config.lowerBound, safe),
    );
  });
}

function removeConflictingIds(
  entities: readonly EntityState[],
  pool: readonly EntityState[],
): EntityState[] {
  const dropIds = new Set<number>();
  entities.forEach((entity) => {
    const conflict = entity.definition.conflictWith;
    if (!conflict || dropIds.has(entity.id)) {
      return;
    }
    pool.forEach((other) => {
      if (other.id !== entity.id && conflict.ids.includes(other.definition.id)) {
        dropIds.add(other.id);
      }
    });
  });
  return dropIds.size === 0
    ? [...entities]
    : entities.filter((e) => !dropIds.has(e.id));
}

/**
 * Normalize and auto-repair safe structural invariants on a mutable {@link GameState} draft
 * (e.g. after external JSON/URL import or user clicking Auto-fix).
 */
export function normalizeGameState(
  draft: MutableDraft<GameState>,
  catalog?: EditorCatalog,
): void {
  if (!EDITABLE_PHASE_SET.has(draft.phase)) {
    draft.phase = "action";
  }
  const isInitPhase =
    draft.phase === "initHands" || draft.phase === "initActives";
  const minRound = isInitPhase ? 0 : 1;
  const maxRound = Math.max(1, draft.config.maxRoundsCount - 1);
  if (!Number.isSafeInteger(draft.roundNumber)) {
    draft.roundNumber = 1;
  }
  draft.roundNumber = Math.min(maxRound, Math.max(minRound, draft.roundNumber));
  if (draft.currentTurn !== 0 && draft.currentTurn !== 1) {
    draft.currentTurn = 0;
  }
  if (draft.winner !== null) {
    draft.winner = null;
  }
  if (!Number.isSafeInteger(draft.config.randomSeed)) {
    draft.config.randomSeed = 0;
  }
  if (!Number.isSafeInteger(draft.iterators.random)) {
    draft.iterators.random = 0;
  }

  const validDiceTypes = new Set<number>(DICE_OPTIONS);
  const validSkillIds = catalog
    ? new Set(catalog.allInitiativeSkills.map((s) => s.id))
    : null;
  const validCharDefIds = catalog
    ? new Set(catalog.characters.map((c) => c.id))
    : null;

  ([0, 1] as const).forEach((who) => {
    const player = draft.players[who];
    player.who = who;
    player.dice = player.dice
      .filter((d) => validDiceTypes.has(d))
      .slice(0, Math.max(0, draft.config.maxDiceCount));
    player.hands = player.hands.slice(0, Math.max(0, draft.config.maxHandsCount));
    player.pile = player.pile.slice(0, Math.max(0, draft.config.maxPileCount));
    player.supports = removeConflictingIds(
      player.supports,
      player.supports,
    ).slice(0, Math.max(0, draft.config.maxSupportsCount)) as MutableDraft<
      EntityState[]
    >;
    player.summons = removeConflictingIds(
      player.summons,
      player.summons,
    ).slice(0, Math.max(0, draft.config.maxSummonsCount)) as MutableDraft<
      EntityState[]
    >;
    player.combatStatuses = removeConflictingIds(
      player.combatStatuses,
      player.combatStatuses,
    ) as MutableDraft<EntityState[]>;

    if (validSkillIds && validCharDefIds) {
      updateRoundSkillLog(player, (next) => {
        Array.from(next.entries()).forEach(([charDefId, skillIds]) => {
          if (!validCharDefIds.has(charDefId)) {
            next.delete(charDefId);
            return;
          }
          const filtered = skillIds.filter((id) => validSkillIds.has(id));
          if (filtered.length > 0) {
            next.set(charDefId, filtered);
          } else {
            next.delete(charDefId);
          }
        });
      });
    }

    const chars = player.characters.filter((c): c is MutableDraft<CharacterState> =>
      Boolean(c),
    );
    chars.forEach((ch) => {
      clampVariables(
        ch.variables as Record<string, number | undefined>,
        ch.definition.varConfigs,
      );
      if (!EDITABLE_AURA_SET.has(ch.variables.aura)) {
        ch.variables.aura = Aura.None;
      }
      ch.variables.alive = ch.variables.health > 0 ? 1 : 0;
    });

    const pool = chars.flatMap((c) => c.entities);
    chars.forEach((ch) => {
      ch.entities = removeConflictingIds(
        ch.entities,
        ch.entities.some((e) => e.definition.conflictWith?.crossCharacter)
          ? pool
          : ch.entities,
      ) as MutableDraft<EntityState[]>;
    });

    if (chars.length > 0 && chars.every((c) => c.variables.alive === 0)) {
      chars[0].variables.health = Math.max(1, chars[0].variables.health);
      chars[0].variables.alive = 1;
    }

    const allowZeroActive = isInitPhase && player.activeCharacterId === 0;
    const activeChar = chars.find((c) => c.id === player.activeCharacterId);
    if (!allowZeroActive && (!activeChar || activeChar.variables.alive === 0)) {
      const fallback = chars.find((c) => c.variables.alive !== 0) ?? chars[0];
      if (fallback) {
        player.activeCharacterId = fallback.id;
      }
    }
  });

  walkGameStates(draft).forEach((item) => {
    clampVariables(
      item.variables as Record<string, number | undefined>,
      item.definition.varConfigs,
    );
  });

  const seenIds = new Set<number>();
  walkGameStates(draft, { includeRemoved: true }).forEach((item) => {
    if (seenIds.has(item.id)) {
      (item as { id: number }).id = allocateNextId(draft);
    }
    seenIds.add(item.id);
  });

  const minId = walkGameStates(draft, { includeRemoved: true }).reduce(
    (min, item) => Math.min(min, item.id),
    0,
  );
  if (
    !Number.isSafeInteger(draft.iterators.id) ||
    seenIds.has(draft.iterators.id) ||
    draft.iterators.id >= minId
  ) {
    draft.iterators.id = minId - 1;
  }
}

function checkVariables(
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
  issues: ValidationIssue[],
  section: EditorSection,
  t: Translator,
) {
  Object.entries(variables).forEach(([key, value]) => {
    const label = formatLabel(key);
    if (!Number.isSafeInteger(value)) {
      issues.push({
        message: t("val.notSafeInteger", { label }),
        section,
        fixable: true,
      });
      return;
    }
    const config = varConfigs[key];
    if (
      config &&
      typeof value === "number" &&
      (value < config.lowerBound || value > config.upperBound)
    ) {
      issues.push({
        message: t("val.varOutOfBounds", {
          label,
          min: config.lowerBound,
          max: config.upperBound,
        }),
        section,
        fixable: true,
      });
    }
  });
}

function checkConflicts(
  entities: readonly EntityState[],
  pool: readonly EntityState[],
  who: PlayerIndex,
  section: EditorSection,
  issues: ValidationIssue[],
  t: Translator,
  locale: Locale,
) {
  const flagged = new Set<number>();
  entities.forEach((entity) => {
    const conflict = entity.definition.conflictWith;
    if (!conflict) {
      return;
    }
    const hasConflict = pool.some(
      (other) =>
        other.id !== entity.id && conflict.ids.includes(other.definition.id),
    );
    if (hasConflict && !flagged.has(entity.id)) {
      flagged.add(entity.id);
      issues.push({
        message: t("val.conflictStatus", {
          who,
          name: getSafeName(entity.definition.id, locale),
        }),
        section,
        fixable: true,
      });
    }
  });
}

/** Validate critical engine invariants before submitting a {@link GameState}. */
export function validateGameState(
  state: GameState,
  catalog: EditorCatalog,
  t: Translator,
  locale: Locale = "zh-CN",
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const globalSection: EditorSection = { kind: "global" };
  const validDice = new Set<number>(DICE_OPTIONS);
  const validSkills = new Set(catalog.allInitiativeSkills.map((s) => s.id));
  const validChars = new Set(catalog.characters.map((c) => c.id));

  if (
    !Number.isSafeInteger(state.config.randomSeed) ||
    !Number.isSafeInteger(state.iterators.random) ||
    !Number.isSafeInteger(state.iterators.id) ||
    !Number.isSafeInteger(state.roundNumber)
  ) {
    issues.push({
      message: t("val.globalIntegerInvalid"),
      section: globalSection,
      fixable: true,
    });
  }

  const isInitPhase =
    state.phase === "initHands" || state.phase === "initActives";
  const minRound = isInitPhase ? 0 : 1;
  if (
    Number.isSafeInteger(state.roundNumber) &&
    (state.roundNumber < minRound ||
      state.roundNumber >= state.config.maxRoundsCount)
  ) {
    issues.push({
      message: t("val.roundOutOfRange"),
      section: globalSection,
      fixable: true,
    });
  }
  if (!EDITABLE_PHASE_SET.has(state.phase)) {
    issues.push({
      message: t("val.unsupportedPhase", { phase: state.phase }),
      section: globalSection,
      fixable: true,
    });
  }
  if (state.currentTurn !== 0 && state.currentTurn !== 1) {
    issues.push({
      message: t("val.invalidCurrentTurn"),
      section: globalSection,
      fixable: true,
    });
  }
  if (state.winner !== null) {
    issues.push({
      message: t("val.winnerMustBeNull"),
      section: globalSection,
      fixable: true,
    });
  }

  ([0, 1] as const).forEach((who) => {
    const player = state.players[who];
    const infoSection: EditorSection = { kind: "playerInfo", who };
    const chars = player.characters.filter((c): c is CharacterState => Boolean(c));

    if (player.who !== who) {
      issues.push({
        message: t("val.playerWhoMismatch", { who }),
        section: infoSection,
        fixable: true,
      });
    }
    if (player.characters.length !== 3 || player.characters.some((c) => !c)) {
      const missingIndex = player.characters.findIndex((c) => !c);
      issues.push({
        message: t("val.characterCountInvalid", { who }),
        section: {
          kind: "character",
          who,
          characterIndex:
            missingIndex >= 0 ? missingIndex : Math.min(2, player.characters.length),
        },
      });
    }

    const aliveChars = chars.filter((c) => c.variables.alive !== 0);
    if (chars.length > 0 && aliveChars.length === 0 && state.winner === null) {
      issues.push({
        message: t("val.zeroAliveCharacters", { who }),
        section: {
          kind: "character",
          who,
          characterIndex: Math.max(0, player.characters.findIndex(Boolean)),
        },
        fixable: true,
      });
    }

    const activeChar = chars.find((c) => c.id === player.activeCharacterId);
    const allowZeroActive = isInitPhase && player.activeCharacterId === 0;
    if (
      !allowZeroActive &&
      (!activeChar || (activeChar.variables.alive === 0 && aliveChars.length > 0))
    ) {
      issues.push({
        message: t("val.activeCharacterMissing", { who }),
        section: { kind: "character", who, characterIndex: 0 },
        fixable: aliveChars.length > 0,
      });
    }

    const capacities: readonly (readonly [
      number,
      number,
      CapacityArea,
      EditorSection,
    ])[] = [
      [player.hands.length, state.config.maxHandsCount, "hands", { kind: "hands", who }],
      [player.pile.length, state.config.maxPileCount, "pile", { kind: "pile", who }],
      [player.supports.length, state.config.maxSupportsCount, "supports", { kind: "supports", who }],
      [player.summons.length, state.config.maxSummonsCount, "summons", { kind: "summons", who }],
      [player.dice.length, state.config.maxDiceCount, "dice", { kind: "dice", who }],
    ];
    capacities.forEach(([count, limit, area, section]) => {
      if (count > limit) {
        issues.push({
          message: t(CAPACITY_AREA_KEYS[area], { who }),
          section,
          fixable: true,
        });
      }
    });

    if (!player.dice.every((d) => validDice.has(d))) {
      issues.push({
        message: t("val.invalidDice", { who }),
        section: { kind: "dice", who },
        fixable: true,
      });
    }

    Array.from(player.roundSkillLog.entries()).forEach(([charDefId, skillIds]) => {
      if (!validChars.has(charDefId) || !skillIds.every((id) => validSkills.has(id))) {
        issues.push({
          message: t("val.invalidRoundSkill", { who }),
          section: infoSection,
          fixable: true,
        });
      }
    });

    const pool = chars.flatMap((c) => c.entities);
    player.characters.forEach((char, characterIndex) => {
      if (!char) {
        return;
      }
      const section: EditorSection = { kind: "character", who, characterIndex };
      const name = `${getSafeName(char.definition.id, locale)} (#${char.definition.id})`;
      checkVariables(
        char.variables,
        char.definition.varConfigs,
        (key) => `${name}.${key}`,
        issues,
        section,
        t,
      );
      if (!EDITABLE_AURA_SET.has(char.variables.aura)) {
        issues.push({
          message: t("val.invalidAura", { who, defId: name }),
          section,
          fixable: true,
        });
      }
      if (
        (char.variables.alive !== 0 && char.variables.alive !== 1) ||
        (char.variables.health <= 0 && char.variables.alive === 1) ||
        (char.variables.health > 0 && char.variables.alive === 0)
      ) {
        issues.push({
          message: t("val.hpAliveMismatch", { who, defId: name }),
          section,
          fixable: true,
        });
      }
      checkConflicts(
        char.entities,
        char.entities.some((e) => e.definition.conflictWith?.crossCharacter)
          ? pool
          : char.entities,
        who,
        section,
        issues,
        t,
        locale,
      );
      char.entities.forEach((entity) => {
        checkVariables(
          entity.variables,
          entity.definition.varConfigs,
          (key) =>
            `${getSafeName(entity.definition.id, locale)} (#${entity.id}).${key}`,
          issues,
          section,
          t,
        );
        entity.attachments.forEach((attachment) => {
          checkVariables(
            attachment.variables,
            attachment.definition.varConfigs,
            (key) =>
              `${getSafeName(attachment.definition.id, locale)} (#${attachment.id}).${key}`,
            issues,
            section,
            t,
          );
        });
      });
    });

    const areas: readonly (readonly [
      "combatStatuses" | "supports" | "summons" | "hands" | "pile",
      EditorSection,
      readonly EntityState[],
    ])[] = [
      ["combatStatuses", { kind: "combatStatuses", who }, player.combatStatuses],
      ["supports", { kind: "supports", who }, player.supports],
      ["summons", { kind: "summons", who }, player.summons],
      ["hands", { kind: "hands", who }, player.hands],
      ["pile", { kind: "pile", who }, player.pile],
    ];
    areas.forEach(([areaKey, section, list]) => {
      if (areaKey !== "hands" && areaKey !== "pile") {
        checkConflicts(list, list, who, section, issues, t, locale);
      }
      list.forEach((entity) => {
        checkVariables(
          entity.variables,
          entity.definition.varConfigs,
          (key) =>
            `${getSafeName(entity.definition.id, locale)} (#${entity.id}).${key}`,
          issues,
          section,
          t,
        );
        entity.attachments.forEach((attachment) => {
          checkVariables(
            attachment.variables,
            attachment.definition.varConfigs,
            (key) =>
              `${getSafeName(attachment.definition.id, locale)} (#${attachment.id}).${key}`,
            issues,
            section,
            t,
          );
        });
      });
    });
  });

  const allStates = walkGameStates(state, { includeRemoved: true });
  const uniqueIds = new Set(allStates.map((item) => item.id));
  if (uniqueIds.size !== allStates.length) {
    issues.push({
      message: t("val.duplicateIds"),
      section: globalSection,
      fixable: true,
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
      section: globalSection,
      fixable: true,
    });
  }

  return issues;
}

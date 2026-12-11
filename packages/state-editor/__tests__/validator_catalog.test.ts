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

import { describe, expect, test } from "vitest";
import type { MutableDraft } from "../src/state";
import type { GameState } from "@gi-tcg/core";
import { DiceType } from "@gi-tcg/typings";
import { createTranslator } from "../src/i18n";
import enDict from "../src/i18n/locales/en";
import zhCnDict from "../src/i18n/locales/zh-CN";
import { getSafeName, matchesSearch } from "../src/state/assets";
import { buildEditorCatalog } from "../src/state/catalog";
import { getPhaseLabel, getPhaseShortLabel } from "../src/state/constants";
import {
  cloneGameState,
  createDefaultGameState,
  createEntityState,
} from "../src/state/factory";
import { addEntity, removeCharacter, transformCharacterDefinition } from "../src/state/mutations";
import { parseEditableSchema, validateEditableSchemaValue } from "../src/state/schema";
import {
  formatSectionLabel,
  getEntityCounterValue,
  isSameSection,
  sectionKey,
} from "../src/state";
import { validateGameState } from "../src/state/validator";

function mutate(
  state: GameState,
  fn: (draft: MutableDraft<GameState>) => void,
): GameState {
  const next = cloneGameState(state) as MutableDraft<GameState>;
  fn(next);
  return next;
}

describe("state-editor validator, catalog, and i18n", () => {
  test("validateGameState reports targeted sections, repairs, and formats messages in both locales", () => {
    const base = createDefaultGameState();
    const cardDef = Array.from(base.data.entities.values())[0]!;

    const invalid: GameState = {
      ...base,
      roundNumber: 99,
      winner: 0,
      players: [
        {
          ...base.players[0],
          dice: [DiceType.Void],
          supports: [
            createEntityState(cardDef, -900001),
            createEntityState(cardDef, -900001),
          ],
        },
        {
          ...base.players[1],
          activeCharacterId: -999999,
        },
      ],
      extensions: base.extensions.map((extension, index) =>
        index === 0 && extension.definition.schema
          ? { ...extension, state: 12345 }
          : extension,
      ),
    };

    const catalog = buildEditorCatalog(invalid, "zh-CN");
    const tEn = createTranslator("en");
    const tZh = createTranslator("zh-CN");
    const issuesEn = validateGameState(invalid, catalog, tEn);
    const issuesZh = validateGameState(invalid, catalog, tZh);

    expect(issuesEn.some((issue) => issue.section?.kind === "global")).toBe(true);
    expect(
      issuesEn.some(
        (issue) => issue.section?.kind === "dice" && issue.section.who === 0,
      ),
    ).toBe(true);
    expect(
      issuesEn.some(
        (issue) =>
          issue.section?.kind === "character" && issue.section.who === 1,
      ),
    ).toBe(true);
    expect(
      issuesEn.some((issue) => issue.message === tEn("val.duplicateIds")),
    ).toBe(true);
    expect(issuesEn.map((i) => i.message)).toContain(tEn("val.roundOutOfRange"));
    expect(issuesEn.map((i) => i.message)).toContain(tEn("val.winnerMustBeNull"));
    expect(issuesZh.some((i) => i.message.includes("回合数"))).toBe(true);
    if (base.extensions[0]?.definition.schema) {
      expect(
        issuesEn.some((i) => i.message.includes("Extension")),
      ).toBe(true);
    }

    // Apply all repairs except extension state (which requires manual value edit).
    const repaired = mutate(invalid, (draft) => {
      issuesEn.forEach((issue) => issue.repair?.(draft));
    });
    const afterRepair = validateGameState(repaired, catalog, tEn);
    expect(
      afterRepair.some((i) => i.message === tEn("val.roundOutOfRange")),
    ).toBe(false);
    expect(
      afterRepair.some((i) => i.message === tEn("val.duplicateIds")),
    ).toBe(false);
    expect(
      afterRepair.some((i) => i.message === tEn("val.iteratorsIdCollision")),
    ).toBe(false);
  });

  test("validateGameState detects HP/alive mismatch, 0 alive chars, iterators.id collision, and conflictWith", () => {
    const base = createDefaultGameState();
    const catalog = buildEditorCatalog(base, "en");
    const tEn = createTranslator("en");

    const sheerCold = base.data.entities.get(121022)!;
    const blazingHeat = base.data.entities.get(163011)!;

    const broken = mutate(base, (draft) => {
      draft.players[0].characters[0].variables.health = 0;
      draft.players[0].characters[0].variables.alive = 1;
      const charTarget = {
        kind: "characterEntities",
        characterId: draft.players[0].characters[0].id,
      } as const;
      addEntity(draft, charTarget, sheerCold);
      addEntity(draft, charTarget, blazingHeat);
      draft.iterators.id = draft.players[0].characters[0].id;
    });

    const issues = validateGameState(broken, catalog, tEn);
    expect(issues.some((i) => i.message.includes("inconsistent"))).toBe(true);
    expect(issues.some((i) => i.message.includes("collides"))).toBe(true);
    expect(issues.some((i) => i.message.includes("mutually exclusive"))).toBe(
      true,
    );

    const fixed = mutate(broken, (draft) => {
      issues.forEach((issue) => issue.repair?.(draft));
    });
    expect(validateGameState(fixed, catalog, tEn)).toEqual([]);

    const zeroAlive = mutate(base, (draft) => {
      draft.players[0].characters.forEach((ch) => {
        ch.variables.health = 0;
        ch.variables.alive = 0;
      });
    });
    expect(
      validateGameState(zeroAlive, catalog, tEn).some((i) =>
        i.message.includes("no alive characters"),
      ),
    ).toBe(true);
  });

  test("allows initHands/initActives with round 0 and activeCharacterId 0", () => {
    const tEn = createTranslator("en");
    const tZh = createTranslator("zh-CN");
    expect(getPhaseLabel("initHands", tEn)).toBe("Initial Hand Phase");
    expect(getPhaseShortLabel("initActives", tZh)).toBe("选出战");

    const base = createDefaultGameState();
    const initState: GameState = {
      ...base,
      phase: "initHands",
      roundNumber: 0,
      players: [
        { ...base.players[0], activeCharacterId: 0 },
        base.players[1],
      ],
    };
    const catalog = buildEditorCatalog(initState, "en");
    expect(validateGameState(initState, catalog, tEn)).toEqual([]);
  });

  test("buildEditorCatalog prioritizes active and transformed character entities", () => {
    const base = createDefaultGameState();
    const furinaOusia = base.data.characters.get(1212)!;
    const withFurina = mutate(base, (draft) => {
      transformCharacterDefinition(draft, 0, 0, furinaOusia);
    });
    const catalogEn = buildEditorCatalog(withFurina, "en");
    const catalogZh = buildEditorCatalog(withFurina, "zh-CN");

    expect(catalogEn.characters.length).toBe(withFurina.data.characters.size);
    const dilucEn = catalogEn.characters.find((c) => c.id === 1301);
    const dilucZh = catalogZh.characters.find((c) => c.id === 1301);
    expect(dilucEn?.name).toBe("Diluc");
    expect(dilucZh?.name).toBe("迪卢克");

    const topEquipmentIds = catalogEn.entitiesByType.equipment
      .slice(0, 15)
      .map((e) => e.id);
    expect(topEquipmentIds).toContain(212111);
  });

  test("zh-CN and en dictionaries share exact keys and resolve asset names", () => {
    expect(Object.keys(enDict).toSorted()).toEqual(
      Object.keys(zhCnDict).toSorted(),
    );

    const tEn = createTranslator("en");
    const tZh = createTranslator("zh-CN");
    expect(tEn("roundBadge", { round: 3 })).toBe("Round 3");
    expect(tZh("roundBadge", { round: 3 })).toBe("第 3 回合");

    expect(getSafeName(1301, "en")).toBe("Diluc");
    expect(getSafeName(1301, "zh-CN")).toBe("迪卢克");
  });

  test("validateEditableSchemaValue checks all schema kinds and nested paths", () => {
    const tEn = createTranslator("en");
    const runValidation = (rawSchema: unknown, value: unknown) => {
      const issues: ReturnType<typeof validateGameState> = [];
      validateEditableSchemaValue(
        parseEditableSchema(rawSchema),
        value,
        999,
        "",
        issues,
        tEn,
      );
      return issues.map((issue) => issue.message);
    };

    expect(runValidation({ type: "string" }, "ok")).toEqual([]);
    expect(runValidation({ type: "string" }, 123)).toHaveLength(1);

    expect(runValidation({ enum: ["a", "b"] }, "a")).toEqual([]);
    expect(runValidation({ enum: ["a", "b"] }, "c")).toHaveLength(1);

    expect(
      runValidation({ type: "integer", minimum: 1, maximum: 5 }, 3),
    ).toEqual([]);
    expect(
      runValidation({ type: "integer", minimum: 1, maximum: 5 }, 2.5),
    ).toHaveLength(1);
    expect(
      runValidation({ type: "integer", minimum: 1, maximum: 5 }, Number.NaN),
    ).toHaveLength(1);
    expect(
      runValidation({ type: "number", minimum: 0, maximum: 10 }, 12),
    ).toHaveLength(1);

    expect(runValidation({ type: "boolean" }, true)).toEqual([]);
    expect(runValidation({ type: "boolean" }, "true")).toHaveLength(1);

    const complexSchema = {
      type: "object",
      properties: {
        pair: {
          type: "array",
          prefixItems: [{ type: "integer" }, { type: "boolean" }],
        },
        tags: {
          type: "array",
          items: { type: "string" },
        },
        opaque: {},
      },
    };
    expect(
      runValidation(complexSchema, {
        pair: [1, false],
        tags: ["x", "y"],
        opaque: { anything: 1 },
      }),
    ).toEqual([]);

    const nestedErrors = runValidation(complexSchema, {
      pair: [1],
      tags: ["ok", 42],
      opaque: null,
    });
    expect(nestedErrors.some((msg) => msg.includes("pair"))).toBe(true);
    expect(nestedErrors.some((msg) => msg.includes("pair[1]"))).toBe(true);
    expect(nestedErrors.some((msg) => msg.includes("tags[1]"))).toBe(true);
  });

  test("getEntityCounterValue and section helpers produce stable keys and localized labels", () => {
    const state = createDefaultGameState();
    const tZh = createTranslator("zh-CN");
    const tEn = createTranslator("en");

    const countedDef = Array.from(state.data.entities.values()).find((def) =>
      Boolean(def.visibleVarName),
    )!;
    const uncountedDef = Array.from(state.data.entities.values()).find(
      (def) => !def.visibleVarName,
    )!;
    const countedEntity = createEntityState(countedDef, -601);
    const uncountedEntity = createEntityState(uncountedDef, -602);

    expect(getEntityCounterValue(countedEntity)).toBe(
      countedEntity.variables[countedDef.visibleVarName!],
    );
    expect(getEntityCounterValue(uncountedEntity)).toBeUndefined();

    expect(sectionKey({ kind: "global" })).toBe("global");
    expect(sectionKey({ kind: "character", who: 1, characterIndex: 2 })).toBe(
      "character:1:2",
    );
    expect(sectionKey({ kind: "dice", who: 0 })).toBe("dice:0");
    expect(
      isSameSection(
        { kind: "character", who: 0, characterIndex: 1 },
        { kind: "character", who: 0, characterIndex: 1 },
      ),
    ).toBe(true);
    expect(
      isSameSection(
        { kind: "character", who: 0, characterIndex: 1 },
        { kind: "character", who: 1, characterIndex: 1 },
      ),
    ).toBe(false);

    expect(formatSectionLabel({ kind: "global" }, state, "zh-CN", tZh)).toBe(
      tZh("globalTitle"),
    );
    expect(
      formatSectionLabel(
        { kind: "character", who: 0, characterIndex: 0 },
        state,
        "en",
        tEn,
      ),
    ).toContain("1");
  });

  test("matchesSearch supports multi-token & tag queries and validateGameState emits localized conflict names and targets", () => {
    const base = createDefaultGameState();
    const catalogEn = buildEditorCatalog(base, "en");
    const tEn = createTranslator("en");

    const dilucOption = catalogEn.characters.find((c) => c.id === 1301)!;
    expect(matchesSearch(dilucOption, "pyro claymore")).toBe(true);
    expect(matchesSearch(dilucOption, "diluc 1301")).toBe(true);
    expect(matchesSearch(dilucOption, "hydro 1301")).toBe(false);

    const sheerCold = base.data.entities.get(121022)!;
    const blazingHeat = base.data.entities.get(163011)!;
    const boundedDef = Array.from(base.data.entities.values()).find(
      (def) =>
        def.type === "support" &&
        Object.values(def.varConfigs).some((cfg) =>
          Number.isFinite(cfg.upperBound),
        ),
    )!;
    const [boundedKey, boundedCfg] = Object.entries(boundedDef.varConfigs).find(
      ([, cfg]) => Number.isFinite(cfg.upperBound),
    )!;
    const broken = mutate(base, (draft) => {
      removeCharacter(draft, 0, 2);
      const charTarget = {
        kind: "characterEntities",
        characterId: draft.players[0].characters[0]!.id,
      } as const;
      addEntity(draft, charTarget, sheerCold);
      addEntity(draft, charTarget, blazingHeat);
      addEntity(draft, { kind: "area", who: 0, area: "supports" }, boundedDef);
      const support = draft.players[0].supports[0]!;
      support.variables[boundedKey] = boundedCfg.upperBound + 10;
    });

    const issues = validateGameState(broken, catalogEn, tEn, "en");
    const missingCharIssue = issues.find((i) =>
      i.message.includes("must have 3 characters"),
    );
    expect(missingCharIssue?.section).toEqual({
      kind: "character",
      who: 0,
      characterIndex: 2,
    });

    const conflictIssue = issues.find((i) =>
      i.message.includes("mutually exclusive"),
    );
    expect(conflictIssue?.message).toContain(getSafeName(sheerCold.id, "en"));

    const varBoundsIssue = issues.find((i) =>
      i.message.includes("out of bounds"),
    );
    expect(varBoundsIssue?.target?.kind).toBe("entity");
  });
});

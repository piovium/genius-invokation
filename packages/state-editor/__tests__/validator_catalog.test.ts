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
import type { Draft } from "immer";
import type { GameState } from "@gi-tcg/core";
import { DiceType } from "@gi-tcg/typings";
import { createTranslator } from "../src/i18n";
import enDict from "../src/i18n/locales/en";
import zhCnDict from "../src/i18n/locales/zh-CN";
import { getSafeName } from "../src/state/assets";
import { buildEditorCatalog } from "../src/state/catalog";
import { getPhaseLabel, getPhaseShortLabel } from "../src/state/constants";
import {
  cloneGameState,
  createDefaultGameState,
  createEntityState,
} from "../src/state/factory";
import { addEntity, transformCharacterDefinition } from "../src/state/mutations";
import { validateGameState } from "../src/state/validator";

function mutate(
  state: GameState,
  fn: (draft: Draft<GameState>) => void,
): GameState {
  const next = cloneGameState(state) as Draft<GameState>;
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
    expect(
      new Set(Object.keys(enDict)).symmetricDifference(
        new Set(Object.keys(zhCnDict)),
      ).size,
    ).toBe(0);

    const tEn = createTranslator("en");
    const tZh = createTranslator("zh-CN");
    expect(tEn("roundBadge", { round: 3 })).toBe("Round 3");
    expect(tZh("roundBadge", { round: 3 })).toBe("第 3 回合");

    expect(getSafeName(1301, "en")).toBe("Diluc");
    expect(getSafeName(1301, "zh-CN")).toBe("迪卢克");
  });
});

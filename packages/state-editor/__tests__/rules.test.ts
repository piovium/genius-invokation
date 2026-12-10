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
import { DiceType } from "@gi-tcg/typings";
import {
  createCharacterState,
  createDefaultGameState,
  createEntityState,
} from "../src/state/factory";
import {
  canDropDragItem,
  canEquipToCharacter,
  computeReorderDelta,
  filterValidCharacterEntities,
  findDuplicateDefinitionIndex,
  findExistingCategoryConflict,
  getEquipmentCategory,
  getEquipmentInvalidity,
  getRelatedCharacterIdFromEntityId,
  isConflictEquipmentCategory,
  moveInArray,
  shuffleList,
  sortDiceList,
  sortImportedCards,
} from "../src/state/rules";
import { getEntityListLimit } from "../src/state/lookup";
import { WEAPON_TAGS } from "../src/state/constants";

describe("state-editor pure domain rules", () => {
  test("sortDiceList sorts dice in canonical core dice order", () => {
    const sorted = sortDiceList([
      DiceType.Geo,
      DiceType.Cryo,
      DiceType.Omni,
      DiceType.Pyro,
    ]);
    expect(sorted).toEqual([
      DiceType.Cryo,
      DiceType.Pyro,
      DiceType.Geo,
      DiceType.Omni,
    ]);
  });

  test("equipment categories and conflict detection match card tags", () => {
    expect(getEquipmentCategory({ tags: ["artifact"] })).toBe("artifact");
    expect(getEquipmentCategory({ tags: ["technique"] })).toBe("technique");
    expect(getEquipmentCategory({ tags: ["weapon", "sword"] })).toBe("weapon");
    expect(getEquipmentCategory({ tags: ["talent"] })).toBe("talent");
    expect(getEquipmentCategory({ tags: ["food"] })).toBe("other");

    expect(isConflictEquipmentCategory("weapon")).toBe(true);
    expect(isConflictEquipmentCategory("artifact")).toBe(true);
    expect(isConflictEquipmentCategory("technique")).toBe(true);
    expect(isConflictEquipmentCategory("talent")).toBe(false);
    expect(isConflictEquipmentCategory("other")).toBe(false);
  });

  test("canEquipToCharacter returns discriminated EquipCheckResult reasons", () => {
    const state = createDefaultGameState();
    const dilucDef = state.data.characters.get(1301)!;
    const diluc = createCharacterState(dilucDef, -100);

    const bowDef = Array.from(state.data.entities.values()).find(
      (def) => def.tags.includes("weapon") && def.tags.includes("bow"),
    );
    const claymoreDef = Array.from(state.data.entities.values()).find(
      (def) => def.tags.includes("weapon") && def.tags.includes("claymore"),
    );
    const foreignTalent = Array.from(state.data.entities.values()).find(
      (def) =>
        def.tags.includes("talent") &&
        Number(def.id.toString().slice(1, -1)) !== dilucDef.id,
    );
    expect(bowDef).toBeDefined();
    expect(claymoreDef).toBeDefined();
    expect(foreignTalent).toBeDefined();
    if (!bowDef || !claymoreDef || !foreignTalent) {
      return;
    }

    expect(
      canEquipToCharacter(createEntityState(claymoreDef, -101), diluc),
    ).toEqual({ ok: true });

    expect(canEquipToCharacter(createEntityState(bowDef, -102), diluc)).toEqual(
      { ok: false, reason: "weaponMismatch" },
    );
    expect(
      canEquipToCharacter(createEntityState(foreignTalent, -103), diluc),
    ).toEqual({ ok: false, reason: "talentRestricted" });

    const defeatedDiluc = {
      ...diluc,
      variables: {
        ...diluc.variables,
        alive: 0 as const,
      },
    };
    expect(
      canEquipToCharacter(createEntityState(claymoreDef, -104), defeatedDiluc),
    ).toEqual({ ok: false, reason: "defeated" });

    const supportDef = Array.from(state.data.entities.values()).find(
      (def) => def.type === "support",
    )!;
    expect(
      canEquipToCharacter(createEntityState(supportDef, -105), diluc),
    ).toEqual({ ok: false, reason: "notEquipment" });

    expect(getRelatedCharacterIdFromEntityId(1121422)).toBe(1214);
  });

  test("filterValidCharacterEntities and findExistingCategoryConflict protect replacement integrity", () => {
    const state = createDefaultGameState();
    const characters = Array.from(state.data.characters.values());
    const swordChar = characters.find((def) => def.tags.includes("sword"));
    const claymoreChar = characters.find((def) => def.tags.includes("claymore"));
    const swordDef = Array.from(state.data.entities.values()).find(
      (def) => def.tags.includes("weapon") && def.tags.includes("sword"),
    );
    const artifactDef = Array.from(state.data.entities.values()).find((def) =>
      def.tags.includes("artifact"),
    );
    expect(swordChar).toBeDefined();
    expect(claymoreChar).toBeDefined();
    expect(swordDef).toBeDefined();
    expect(artifactDef).toBeDefined();
    if (!swordChar || !claymoreChar || !swordDef || !artifactDef) {
      return;
    }

    const swordEntity = createEntityState(swordDef, -110);
    const artifactEntity = createEntityState(artifactDef, -111);
    const entities = [artifactEntity, swordEntity];

    expect(
      getEquipmentInvalidity(swordDef, claymoreChar),
    ).toBe("weapon");
    expect(
      filterValidCharacterEntities(entities, claymoreChar).map(
        (entity) => entity.definition.id,
      ),
    ).toEqual([artifactDef.id]);

    expect(
      findExistingCategoryConflict(entities, { tags: ["weapon", ...WEAPON_TAGS] }),
    ).toEqual({ index: 1, category: "weapon" });
    expect(findDuplicateDefinitionIndex(entities, swordDef.id)).toBe(1);
    expect(findDuplicateDefinitionIndex(entities, 9999999)).toBe(-1);
  });

  test("sortImportedCards places legend cards first without mutating input", () => {
    const state = createDefaultGameState();
    const legendCard = Array.from(state.data.entities.values()).find((def) =>
      def.tags.includes("legend"),
    );
    const regularCard = Array.from(state.data.entities.values()).find(
      (def) => def.type === "eventCard" && !def.tags.includes("legend"),
    );
    expect(legendCard).toBeDefined();
    expect(regularCard).toBeDefined();
    if (!legendCard || !regularCard) {
      return;
    }

    const input = [regularCard, legendCard, regularCard];
    const sorted = sortImportedCards(input);
    expect(sorted[0]).toBe(legendCard);
    expect(input[0]).toBe(regularCard);
  });

  test("moveInArray respects boundaries and ignores no-op indices", () => {
    expect(moveInArray(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(moveInArray(["a", "b", "c"], 2, -2)).toEqual(["c", "a", "b"]);
    expect(moveInArray(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
    expect(moveInArray(["a", "b", "c"], -1, 1)).toEqual(["a", "b", "c"]);
    expect(moveInArray(["a", "b", "c"], 5, -1)).toEqual(["a", "b", "c"]);
    expect(moveInArray(["a", "b", "c"], 1, 0)).toEqual(["a", "b", "c"]);
  });

  test("computeReorderDelta places dragged item before or after target index accurately", () => {
    const items = ["a", "b", "c", "d"];
    expect(
      moveInArray(items, 0, computeReorderDelta(0, 2, "before")),
    ).toEqual(["b", "a", "c", "d"]);
    expect(
      moveInArray(items, 0, computeReorderDelta(0, 2, "after")),
    ).toEqual(["b", "c", "a", "d"]);
    expect(
      moveInArray(items, 3, computeReorderDelta(3, 1, "before")),
    ).toEqual(["a", "d", "b", "c"]);
    expect(
      moveInArray(items, 3, computeReorderDelta(3, 1, "after")),
    ).toEqual(["a", "b", "d", "c"]);
    expect(computeReorderDelta(1, 2, "before")).toBe(0);
    expect(computeReorderDelta(2, 1, "after")).toBe(0);
  });

  test("shuffleList preserves multiset deterministically without mutating input", () => {
    const original = [1, 2, 3, 4, 5, 6];
    let seed = 42;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const shuffledA = shuffleList(original, nextRand);

    seed = 42;
    const shuffledB = shuffleList(original, nextRand);

    expect(shuffledA).toEqual(shuffledB);
    expect(shuffledA).not.toEqual(original);
    expect([...shuffledA].sort((a, b) => a - b)).toEqual(original);
    expect(original).toEqual([1, 2, 3, 4, 5, 6]);
  });

  test("canDropDragItem and getEntityListLimit enforce domain drop rules and zone capacities", () => {
    const base = createDefaultGameState();
    const bowDef = Array.from(base.data.entities.values()).find(
      (def) => def.tags.includes("weapon") && def.tags.includes("bow"),
    )!;
    const claymoreDef = Array.from(base.data.entities.values()).find(
      (def) => def.tags.includes("weapon") && def.tags.includes("claymore"),
    )!;
    const supportDef = Array.from(base.data.entities.values()).find(
      (def) => def.type === "support",
    )!;
    const handsTarget = { kind: "collection", who: 0, area: "hands" } as const;

    expect(
      getEntityListLimit(base, { kind: "area", who: 0, area: "supports" }),
    ).toBe(base.config.maxSupportsCount);
    expect(getEntityListLimit(base, handsTarget)).toBe(base.config.maxHandsCount);

    const state = {
      ...base,
      players: [
        {
          ...base.players[0],
          hands: [
            createEntityState(claymoreDef, -9001),
            createEntityState(bowDef, -9002),
            createEntityState(supportDef, -9003),
          ],
        },
        base.players[1],
      ] as [typeof base.players[0], typeof base.players[1]],
    };

    // Valid claymore drop onto Diluc (slot 0), invalid bow drop onto Diluc.
    expect(
      canDropDragItem(
        state,
        { kind: "entity", target: handsTarget, index: 0, entityId: -9001 },
        { kind: "character", who: 0, characterIndex: 0 },
      ),
    ).toBe(true);
    expect(
      canDropDragItem(
        state,
        { kind: "entity", target: handsTarget, index: 1, entityId: -9002 },
        { kind: "character", who: 0, characterIndex: 0 },
      ),
    ).toBe(false);

    // Support card can drop to own supports, non-support cannot.
    expect(
      canDropDragItem(
        state,
        { kind: "entity", target: handsTarget, index: 2, entityId: -9003 },
        { kind: "area", who: 0, area: "supports" },
      ),
    ).toBe(true);
    expect(
      canDropDragItem(
        state,
        { kind: "entity", target: handsTarget, index: 0, entityId: -9001 },
        { kind: "area", who: 0, area: "supports" },
      ),
    ).toBe(false);
  });
});

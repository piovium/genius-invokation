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
import { createCharacterState, createDefaultGameState, createEntityState } from "../src/state/factory";
import { WEAPON_TAGS } from "../src/state/constants";
import {
  canEquipToCharacter,
  filterValidCharacterEntities,
  findDuplicateDefinitionIndex,
  findExistingCategoryConflict,
  getEntityListLimit,
  getEquipmentCategory,
  getEquipmentInvalidity,
  getRelatedCharacterIdFromEntityId,
  isConflictEquipmentCategory,
  moveInArray,
  shuffleList,
  sortDiceList,
  sortImportedCards,
} from "../src/state/ops";

describe("state-editor pure domain rules", () => {
  test("sortDiceList sorts dice in canonical core dice order", () => {
    expect(
      sortDiceList([
        DiceType.Geo,
        DiceType.Cryo,
        DiceType.Omni,
        DiceType.Pyro,
      ]),
    ).toEqual([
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

  test("canEquipToCharacter supports transformed character forms and rejects invalid equips", () => {
    const state = createDefaultGameState();
    const dilucDef = state.data.characters.get(1301)!;
    const diluc = createCharacterState(dilucDef, -100);

    const bowDef = Array.from(state.data.entities.values()).find(
      (def) => def.tags.includes("weapon") && def.tags.includes("bow"),
    )!;
    const claymoreDef = Array.from(state.data.entities.values()).find(
      (def) => def.tags.includes("weapon") && def.tags.includes("claymore"),
    )!;
    const foreignTalent = Array.from(state.data.entities.values()).find(
      (def) =>
        def.tags.includes("talent") &&
        Number(def.id.toString().slice(1, -1)) !== dilucDef.id,
    )!;

    expect(
      canEquipToCharacter(createEntityState(claymoreDef, -101), diluc),
    ).toEqual({ ok: true });
    expect(canEquipToCharacter(createEntityState(bowDef, -102), diluc)).toEqual(
      { ok: false, reason: "weaponMismatch" },
    );
    expect(
      canEquipToCharacter(createEntityState(foreignTalent, -103), diluc),
    ).toEqual({ ok: false, reason: "talentRestricted" });

    // Transformed forms match their base character's talent cards.
    const transformedPairs: readonly (readonly [number, number])[] = [
      [1212, 212111], // Furina Ousia
      [6301, 221021], // Crimson Witch of Embers
      [6605, 211161], // Skirk01
      [6606, 213171], // DurinBlack
    ];
    transformedPairs.forEach(([charId, talentId]) => {
      const charDef = state.data.characters.get(charId);
      const talentDef = state.data.entities.get(talentId);
      expect(charDef).toBeDefined();
      expect(talentDef).toBeDefined();
      expect(talentDef?.type).toBe("equipment");
      expect(
        canEquipToCharacter(
          createEntityState(talentDef!, -150),
          createCharacterState(charDef!, -151),
        ),
      ).toEqual({ ok: true });
      expect(getEquipmentInvalidity(talentDef!, charDef!)).toBeNull();
    });

    expect(getRelatedCharacterIdFromEntityId(1121422)).toBe(1214);
  });

  test("filterValidCharacterEntities and findExistingCategoryConflict protect replacement integrity", () => {
    const state = createDefaultGameState();
    const characters = Array.from(state.data.characters.values());
    const claymoreChar = characters.find((def) => def.tags.includes("claymore"))!;
    const swordDef = Array.from(state.data.entities.values()).find(
      (def) => def.tags.includes("weapon") && def.tags.includes("sword"),
    )!;
    const artifactDef = Array.from(state.data.entities.values()).find((def) =>
      def.tags.includes("artifact"),
    )!;

    const swordEntity = createEntityState(swordDef, -110);
    const artifactEntity = createEntityState(artifactDef, -111);
    const entities = [artifactEntity, swordEntity];

    expect(getEquipmentInvalidity(swordDef, claymoreChar)).toBe("weapon");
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
    )!;
    const regularCard = Array.from(state.data.entities.values()).find(
      (def) => def.type === "eventCard" && !def.tags.includes("legend"),
    )!;

    const input = [regularCard, legendCard, regularCard];
    const sorted = sortImportedCards(input);
    expect(sorted[0]).toBe(legendCard);
    expect(input[0]).toBe(regularCard);
  });

  test("moveInArray reorders elements cleanly and getEntityListLimit resolves area caps", () => {
    expect(moveInArray(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(moveInArray(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
    const base = createDefaultGameState();
    expect(
      getEntityListLimit(base, { kind: "area", who: 0, area: "supports" }),
    ).toBe(base.config.maxSupportsCount);
  });

  test("shuffleList preserves multiset without mutating input", () => {
    const original = [1, 2, 3, 4, 5, 6];
    const shuffled = shuffleList(original);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(original);
    expect(original).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

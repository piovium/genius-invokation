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
import { CURRENT_VERSION } from "@gi-tcg/core";
import getData from "@gi-tcg/data";
import { SPECIAL_ENERGY_KEYS } from "../src/i18n";
import enDict from "../src/i18n/locales/en";
import zhCnDict from "../src/i18n/locales/zh-CN";
import {
  CHARACTER_FORM_GROUPS,
  getBaseCharacterId,
  getCharacterTransformFormIds,
} from "../src/state/rules";

function extractPlaceholders(template: string): string[] {
  return Array.from(
    new Set(Array.from(template.matchAll(/\{\{(\w+)\}\}/g), (match) => match[1])),
  ).toSorted();
}

describe("state-editor cross-module guardrails", () => {
  test("zh-CN and en dictionaries share exact keys and identical interpolation placeholders", () => {
    const enKeys = Object.keys(enDict).toSorted();
    const zhKeys = Object.keys(zhCnDict).toSorted();
    expect(enKeys).toEqual(zhKeys);

    enKeys.forEach((key) => {
      const typedKey = key as keyof typeof zhCnDict;
      expect(
        extractPlaceholders(enDict[typedKey]),
        `placeholder mismatch for i18n key "${key}"`,
      ).toEqual(extractPlaceholders(zhCnDict[typedKey]));
    });
  });

  test("CHARACTER_FORM_GROUPS entries exist in game data and transform lookups are symmetric", () => {
    const data = getData(CURRENT_VERSION);
    CHARACTER_FORM_GROUPS.forEach((group) => {
      expect(group.length).toBeGreaterThanOrEqual(2);
      const baseId = group[0];
      group.forEach((id) => {
        expect(data.characters.has(id)).toBe(true);
        expect(getBaseCharacterId(id)).toBe(baseId);
        const others = getCharacterTransformFormIds(id);
        expect(others.toSorted()).toEqual(
          group.filter((candidate) => candidate !== id).toSorted(),
        );
      });
    });
  });

  test("SPECIAL_ENERGY_KEYS covers all specialEnergy variable names in current data", () => {
    const data = getData(CURRENT_VERSION);
    const specialVars = new Set<string>();
    data.characters.forEach((character) => {
      if (character.specialEnergy) {
        specialVars.add(character.specialEnergy.variableName);
      }
    });
    specialVars.forEach((varName) => {
      expect(SPECIAL_ENERGY_KEYS[varName]).toBeDefined();
    });
  });
});

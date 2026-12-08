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
  EntityDefinition,
  EntityState,
} from "@gi-tcg/core";
import type { DiceType } from "@gi-tcg/typings";
import { diceIndex, toSortedBy } from "@gi-tcg/utils";
import { createTranslator, type Locale } from "../i18n";
import { WEAPON_TAGS } from "./constants";
import type { ConflictEquipmentCategory, EquipmentCategory } from "./types";

function getWeaponTag(tags: readonly string[]) {
  return WEAPON_TAGS.find((tag) => tags.includes(tag));
}

export function getEquipmentCategory(
  definition: Pick<EntityDefinition, "tags">,
): EquipmentCategory {
  if (definition.tags.includes("artifact")) {
    return "artifact";
  }
  if (definition.tags.includes("technique")) {
    return "technique";
  }
  if (definition.tags.includes("weapon")) {
    return "weapon";
  }
  if (definition.tags.includes("talent")) {
    return "talent";
  }
  return "other";
}

export function isConflictEquipmentCategory(
  category: EquipmentCategory,
): category is ConflictEquipmentCategory {
  return (
    category === "weapon" ||
    category === "artifact" ||
    category === "technique"
  );
}

export function getEquipmentInvalidity(
  definition: { readonly tags: readonly string[]; readonly id: number },
  characterDefinition: {
    readonly tags: readonly string[];
    readonly id: number;
  },
): "weapon" | "talent" | null {
  const entityWeaponTag = getWeaponTag(definition.tags);
  const characterWeaponTag = getWeaponTag(characterDefinition.tags);
  if (entityWeaponTag && entityWeaponTag !== characterWeaponTag) {
    return "weapon";
  }
  if (definition.tags.includes("talent")) {
    const relatedCharacterId = Number(definition.id.toString().slice(1, -1));
    if (characterDefinition.id !== relatedCharacterId) {
      return "talent";
    }
  }
  return null;
}

export function canEquipToCharacter(
  equipment: EntityState,
  character: CharacterState,
  locale: Locale = "zh-CN",
): { readonly canEquip: boolean; readonly reason?: string } {
  const t = createTranslator(locale);
  if (character.variables.alive === 0) {
    return { canEquip: false, reason: t("ruleCharacterDefeated") };
  }
  const invalidity = getEquipmentInvalidity(
    equipment.definition,
    character.definition,
  );
  if (invalidity === "talent") {
    return { canEquip: false, reason: t("ruleTalentRestricted") };
  }
  if (invalidity === "weapon") {
    return { canEquip: false, reason: t("ruleWeaponMismatch") };
  }
  return { canEquip: true };
}

export function findExistingCategoryConflict(
  entities: readonly EntityState[],
  definition: Pick<EntityDefinition, "tags">,
): { readonly index: number; readonly category: ConflictEquipmentCategory } | null {
  const category = getEquipmentCategory(definition);
  if (!isConflictEquipmentCategory(category)) {
    return null;
  }
  const index = entities.findIndex(
    (item) => getEquipmentCategory(item.definition) === category,
  );
  return index !== -1 ? { index, category } : null;
}

export function findDuplicateDefinitionIndex<
  T extends { readonly definition: { readonly id: number } },
>(items: readonly T[], definitionId: number): number {
  return items.findIndex((item) => item.definition.id === definitionId);
}

export function filterValidCharacterEntities(
  entities: readonly EntityState[],
  characterDefinition: {
    readonly tags: readonly string[];
    readonly id: number;
  },
): EntityState[] {
  return entities.filter(
    (entity) => !getEquipmentInvalidity(entity.definition, characterDefinition),
  );
}

export function moveInArray<T>(
  items: readonly T[],
  index: number,
  delta: number,
): T[] {
  const nextIndex = index + delta;
  if (nextIndex < 0 || nextIndex >= items.length) {
    return [...items];
  }
  const next = [...items];
  const [value] = next.splice(index, 1);
  next.splice(nextIndex, 0, value);
  return next;
}

export function shuffleList<T>(items: readonly T[]): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    const current = result[index];
    result[index] = result[swapIndex];
    result[swapIndex] = current;
  }
  return result;
}

export function sortImportedCards<T extends EntityDefinition>(
  definitions: readonly T[],
): T[] {
  return [...definitions].sort((left, right) => {
    const leftScore = left.tags.includes("legend") ? 0 : 1;
    const rightScore = right.tags.includes("legend") ? 0 : 1;
    return leftScore - rightScore;
  });
}

export function sortDiceList(dice: readonly DiceType[]): DiceType[] {
  return toSortedBy(dice, (item) => diceIndex(item));
}

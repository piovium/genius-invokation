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
  GameState,
} from "@gi-tcg/core";
import type { DiceType } from "@gi-tcg/typings";
import { diceIndex, toSortedBy } from "@gi-tcg/utils";
import { WEAPON_TAGS } from "./constants";
import { getEntityListLimit, getPlayer } from "./lookup";
import type {
  ConflictEquipmentCategory,
  EditorDragItem,
  EditorDropDestination,
  EquipCheckResult,
  EquipmentCategory,
} from "./types";

const WEAPON_TAG_SET: ReadonlySet<string> = new Set(WEAPON_TAGS);

function getWeaponTag(tags: readonly string[]): string | undefined {
  return WEAPON_TAG_SET.intersection(new Set(tags)).values().next().value;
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

export function getRelatedCharacterIdFromEntityId(id: number): number | null {
  if ((id >= 100000 && id <= 999999) || (id >= 1000000 && id <= 9999999)) {
    const idText = String(id);
    if (idText[0] === "1" || idText[0] === "2") {
      return Number(idText.slice(1, 5));
    }
  }
  return null;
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
    const relatedCharacterId = getRelatedCharacterIdFromEntityId(definition.id);
    if (relatedCharacterId !== null && characterDefinition.id !== relatedCharacterId) {
      return "talent";
    }
  }
  return null;
}

export function canEquipToCharacter(
  equipment: EntityState,
  character: CharacterState,
): EquipCheckResult {
  if (equipment.definition.type !== "equipment") {
    return { ok: false, reason: "notEquipment" };
  }
  if (character.variables.alive === 0) {
    return { ok: false, reason: "defeated" };
  }
  const invalidity = getEquipmentInvalidity(
    equipment.definition,
    character.definition,
  );
  if (invalidity === "talent") {
    return { ok: false, reason: "talentRestricted" };
  }
  if (invalidity === "weapon") {
    return { ok: false, reason: "weaponMismatch" };
  }
  return { ok: true };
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

export function moveInArray<T>(items: T[], index: number, delta: number): T[];
export function moveInArray<T>(
  items: readonly T[],
  index: number,
  delta: number,
): readonly T[];
export function moveInArray<T>(
  items: readonly T[],
  index: number,
  delta: number,
): readonly T[] {
  const nextIndex = index + delta;
  if (
    index < 0 ||
    index >= items.length ||
    nextIndex < 0 ||
    nextIndex >= items.length ||
    nextIndex === index
  ) {
    return items;
  }
  return items.toSpliced(index, 1).toSpliced(nextIndex, 0, items[index]);
}

export function computeReorderDelta(
  fromIndex: number,
  targetIndex: number,
  position: "before" | "after",
): number {
  const nextIndex =
    fromIndex < targetIndex
      ? position === "before"
        ? targetIndex - 1
        : targetIndex
      : position === "before"
        ? targetIndex
        : targetIndex + 1;
  return nextIndex - fromIndex;
}

/** Deterministic Mulberry32 PRNG keyed by a 32-bit seed. */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canDropDragItem(
  state: GameState,
  item: EditorDragItem,
  destination: EditorDropDestination,
): boolean {
  if (destination.kind === "character") {
    if (item.kind === "character") {
      return (
        item.who === destination.who &&
        item.index !== destination.characterIndex
      );
    }
    if (
      item.kind !== "entity" ||
      item.target.kind !== "collection" ||
      item.target.who !== destination.who ||
      item.target.area !== "hands"
    ) {
      return false;
    }
    const targetCharacter =
      getPlayer(state, destination.who).characters[destination.characterIndex];
    const card = getPlayer(state, destination.who).hands[item.index];
    return Boolean(
      targetCharacter &&
        card &&
        card.definition.type === "equipment" &&
        canEquipToCharacter(card, targetCharacter).ok,
    );
  }

  if (item.kind !== "entity") {
    return false;
  }
  const destList = getPlayer(state, destination.who)[destination.area];
  const limit = getEntityListLimit(state, destination);
  if (typeof limit === "number" && destList.length >= limit) {
    return false;
  }

  if (destination.kind === "area") {
    return (
      item.target.kind === "collection" &&
      item.target.who === destination.who &&
      item.target.area === "hands" &&
      getPlayer(state, destination.who).hands[item.index]?.definition.type ===
        "support"
    );
  }

  if (destination.area === "pile") {
    return (
      item.target.kind === "collection" &&
      item.target.who === destination.who &&
      item.target.area === "hands"
    );
  }

  return (
    (item.target.kind === "collection" &&
      item.target.who === destination.who &&
      item.target.area === "pile") ||
    (item.target.kind === "area" &&
      item.target.who === destination.who &&
      item.target.area === "supports")
  );
}

export function shuffleList<T>(
  items: readonly T[],
  rng: () => number,
): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(rng() * (index + 1));
    const current = result[index];
    result[index] = result[swapIndex];
    result[swapIndex] = current;
  }
  return result;
}

export function sortImportedCards<T extends EntityDefinition>(
  definitions: readonly T[],
): T[] {
  return definitions.toSorted((left, right) => {
    const leftScore = left.tags.includes("legend") ? 0 : 1;
    const rightScore = right.tags.includes("legend") ? 0 : 1;
    return leftScore - rightScore;
  });
}

export function sortDiceList(dice: readonly DiceType[]): DiceType[] {
  return toSortedBy(dice, (item) => diceIndex(item));
}

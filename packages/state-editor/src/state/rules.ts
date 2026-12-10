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
  EntityType,
  GameState,
} from "@gi-tcg/core";
import type { DiceType } from "@gi-tcg/typings";
import { diceIndex, toSortedBy } from "@gi-tcg/utils";
import { WEAPON_TAGS } from "./constants";
import {
  getEntityList,
  getEntityListLimit,
  isSameEntityListTarget,
} from "./lookup";
import type {
  ConflictEquipmentCategory,
  EditorDragItem,
  EditorDropDestination,
  EquipCheckResult,
  EquipmentCategory,
  PlayerEntityArea,
} from "./types";

const WEAPON_TAG_SET: ReadonlySet<string> = new Set(WEAPON_TAGS);

/** Map transformed character form IDs back to their canonical base character ID. */
const BASE_CHARACTER_ID_MAP = new Map<number, number>([
  [1212, 1211], // Furina Ousia -> Furina Pneuma
  [6301, 2102], // Crimson Witch of Embers -> La Signora
  [6601, 2602], // Azhdaha Cryo -> Azhdaha
  [6602, 2602], // Azhdaha Hydro -> Azhdaha
  [6603, 2602], // Azhdaha Pyro -> Azhdaha
  [6604, 2602], // Azhdaha Electro -> Azhdaha
  [6605, 1116], // Skirk (Sevenphase Flash) -> Skirk
  [6606, 1317], // Durin (Black) -> Durin (White)
]);

const CHARACTER_FORM_GROUPS: readonly (readonly number[])[] = [
  [1211, 1212],
  [2102, 6301],
  [2602, 6601, 6602, 6603, 6604],
  [1116, 6605],
  [1317, 6606],
];

const AREA_ENTITY_TYPES = {
  combatStatuses: "combatStatus",
  supports: "support",
  summons: "summon",
} as const satisfies Record<PlayerEntityArea, EntityType>;

export function getBaseCharacterId(characterId: number): number {
  return BASE_CHARACTER_ID_MAP.get(characterId) ?? characterId;
}

export function getCharacterTransformFormIds(
  characterId: number,
): readonly number[] {
  const baseId = getBaseCharacterId(characterId);
  const group = CHARACTER_FORM_GROUPS.find((ids) => ids.includes(baseId));
  return group ? group.filter((id) => id !== characterId) : [];
}

function getWeaponTag(tags: readonly string[]) {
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
    if (
      relatedCharacterId !== null &&
      getBaseCharacterId(characterDefinition.id) !==
        getBaseCharacterId(relatedCharacterId)
    ) {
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
) {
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
    if (item.kind !== "entity") {
      return false;
    }
    const targetCharacter =
      state.players[destination.who].characters[destination.characterIndex];
    const entity = getEntityList(state, item.target)?.[item.index];
    if (!targetCharacter || !entity) {
      return false;
    }
    if (
      item.target.kind === "characterEntities" &&
      item.target.characterId === targetCharacter.id
    ) {
      return false;
    }
    if (entity.definition.type === "equipment") {
      return canEquipToCharacter(entity, targetCharacter).ok;
    }
    return (
      item.target.kind === "characterEntities" &&
      entity.definition.type === "status"
    );
  }

  if (item.kind !== "entity" || isSameEntityListTarget(item.target, destination)) {
    return false;
  }
  const entity = getEntityList(state, item.target)?.[item.index];
  if (!entity) {
    return false;
  }
  const destList = state.players[destination.who][destination.area];
  const limit = getEntityListLimit(state, destination);
  if (typeof limit === "number" && destList.length >= limit) {
    return false;
  }

  if (destination.kind === "area") {
    return entity.definition.type === AREA_ENTITY_TYPES[destination.area];
  }

  if (item.target.kind === "characterEntities") {
    return entity.definition.type === "equipment";
  }
  if (item.target.kind === "area") {
    return item.target.area === "supports";
  }
  return true;
}

export function shuffleList<T>(
  items: readonly T[],
  rng: () => number = Math.random,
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

export function sortDiceList<T extends DiceType>(dice: readonly T[]): T[] {
  return toSortedBy(dice, (item) => diceIndex(item));
}

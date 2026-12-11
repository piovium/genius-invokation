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

import {
  PlungingStatus,
  StateSymbol,
  type AnyState,
  type AttachmentDefinition,
  type AttachmentState,
  type CharacterDefinition,
  type CharacterState,
  type EntityDefinition,
  type EntityState,
  type GameState,
  type PlayerState,
} from "@gi-tcg/core";
import { Aura, type DiceType } from "@gi-tcg/typings";
import { diceIndex, toSortedBy } from "@gi-tcg/utils";
import type { Locale, Translator } from "../i18n";
import { getDefinitionName } from "./catalog";
import { DICE_OPTIONS, WEAPON_TAGS, type EditableDiceType } from "./constants";
import {
  cloneEntityState,
  createAttachmentState,
  createCharacterState,
  createEntityState,
} from "./factory";
import type {
  CharacterEnergyInfo,
  ConflictEquipmentCategory,
  CoreCharacterVariableKey,
  EditorDragItem,
  EditorDropDestination,
  EditorSection,
  EntityListTarget,
  EquipCheckResult,
  EquipmentCategory,
  MutableDraft,
  ParsedDeckCode,
  PlayerEntityArea,
  PlayerIndex,
} from "./types";

// ---------------------------------------------------------------------------
// Section helpers
// ---------------------------------------------------------------------------

export function sectionKey(section: EditorSection): string {
  if (section.kind === "global") {
    return "global";
  }
  if (section.kind === "character") {
    return `character:${section.who}:${section.characterIndex}`;
  }
  return `${section.kind}:${section.who}`;
}

export function isSameSection(a: EditorSection, b: EditorSection): boolean {
  return sectionKey(a) === sectionKey(b);
}

export function formatSectionLabel(
  section: EditorSection,
  state: GameState,
  locale: Locale,
  t: Translator,
): string {
  switch (section.kind) {
    case "global":
      return t("globalTitle");
    case "pile":
      return t("pileInspectorTitle", { who: section.who });
    case "hands":
      return t("handsInspectorTitle", { who: section.who });
    case "supports":
      return t("areaInspectorTitle", { who: section.who, area: t("supports") });
    case "summons":
      return t("areaInspectorTitle", { who: section.who, area: t("summons") });
    case "combatStatuses":
      return t("areaInspectorTitle", {
        who: section.who,
        area: t("combatStatuses"),
      });
    case "dice":
      return t("diceInspectorTitle", { who: section.who });
    case "playerInfo":
      return t("playerInfoTitle", { who: section.who });
    case "deckImport":
      return t("deckImportTitle", { who: section.who });
    case "character": {
      const character =
        state.players[section.who].characters[section.characterIndex];
      if (!character) {
        return t("characterUnselectedTitle", {
          index: section.characterIndex + 1,
        });
      }
      return t("characterTitle", {
        index: section.characterIndex + 1,
        name: getDefinitionName(character.definition, locale),
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

const CORE_CHARACTER_VARIABLE_MAP = {
  health: true,
  energy: true,
  maxHealth: true,
  maxEnergy: true,
  aura: true,
  alive: true,
} as const satisfies Record<CoreCharacterVariableKey, true>;

export const CORE_CHARACTER_VARIABLE_KEYS = new Set<string>(
  Object.keys(CORE_CHARACTER_VARIABLE_MAP),
);

export function isSameEntityListTarget(
  a: EntityListTarget,
  b: EntityListTarget,
): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  switch (a.kind) {
    case "characterEntities":
      return b.kind === "characterEntities" && a.characterId === b.characterId;
    case "area":
      return b.kind === "area" && a.who === b.who && a.area === b.area;
    case "collection":
      return b.kind === "collection" && a.who === b.who && a.area === b.area;
  }
}

export function getEntityListLimit(
  state: Pick<GameState, "config">,
  target: EntityListTarget,
): number | undefined {
  if (target.kind === "characterEntities") {
    return undefined;
  }
  if (target.kind === "collection") {
    return target.area === "pile"
      ? state.config.maxPileCount
      : state.config.maxHandsCount;
  }
  switch (target.area) {
    case "supports":
      return state.config.maxSupportsCount;
    case "summons":
      return state.config.maxSummonsCount;
    case "combatStatuses":
      return undefined;
  }
}

export function getEntityList(
  state: GameState,
  target: EntityListTarget,
): readonly EntityState[] | null {
  switch (target.kind) {
    case "characterEntities":
      return getCharacter(state, target.characterId)?.entities ?? null;
    case "area":
    case "collection":
      return state.players[target.who][target.area];
  }
}

export function walkEntityTree(
  entity: EntityState,
): (EntityState | AttachmentState)[] {
  return [entity, ...entity.attachments];
}

function walkRemovedState(item: AnyState): AnyState[] {
  if (item[StateSymbol] === "character") {
    return [item, ...item.entities.flatMap(walkEntityTree)];
  }
  if (item[StateSymbol] === "entity") {
    return walkEntityTree(item);
  }
  return [item];
}

export function walkGameStates(
  state: GameState,
  options?: { readonly includeRemoved?: boolean },
): AnyState[] {
  return state.players.flatMap((player) => [
    ...player.characters
      .filter((ch): ch is CharacterState => Boolean(ch))
      .flatMap((ch) => [ch, ...ch.entities.flatMap(walkEntityTree)]),
    ...[
      ...player.combatStatuses,
      ...player.summons,
      ...player.supports,
      ...player.hands,
      ...player.pile,
    ].flatMap(walkEntityTree),
    ...(options?.includeRemoved
      ? player.removedEntities.flatMap(walkRemovedState)
      : []),
  ]);
}

export function findEntityById(
  state: GameState,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): AnyState | null {
  return (
    walkGameStates(state, {
      includeRemoved: options?.includeRemoved ?? false,
    }).find((item) => item.id === id) ?? null
  );
}

export function getCharacter(
  state: MutableDraft<GameState>,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): MutableDraft<CharacterState> | null;
export function getCharacter(
  state: GameState,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): CharacterState | null;
export function getCharacter(
  state: GameState,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): CharacterState | null {
  const target = findEntityById(state, id, options);
  return target && target[StateSymbol] === "character" ? target : null;
}

export function getEntity(
  state: MutableDraft<GameState>,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): MutableDraft<EntityState> | null;
export function getEntity(
  state: GameState,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): EntityState | null;
export function getEntity(
  state: GameState,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): EntityState | null {
  const target = findEntityById(state, id, options);
  return target && target[StateSymbol] === "entity" ? target : null;
}

export function getAttachment(
  state: MutableDraft<GameState>,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): MutableDraft<AttachmentState> | null;
export function getAttachment(
  state: GameState,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): AttachmentState | null;
export function getAttachment(
  state: GameState,
  id: number,
  options?: { readonly includeRemoved?: boolean },
): AttachmentState | null {
  const target = findEntityById(state, id, options);
  return target && target[StateSymbol] === "attachment" ? target : null;
}

export function getCharacterEnergy(
  character: CharacterState,
): CharacterEnergyInfo {
  const special = character.definition.specialEnergy;
  if (special) {
    return {
      variableName: special.variableName,
      current: character.variables[special.variableName] ?? 0,
      max: special.slotSize,
      isSpecial: true,
    };
  }
  return {
    variableName: "energy",
    current: character.variables.energy,
    max: character.variables.maxEnergy,
    isSpecial: false,
  };
}

export function getExtraCharacterVariables(
  character: CharacterState,
): [string, number | undefined][] {
  const specialVar = character.definition.specialEnergy?.variableName;
  return Object.entries(character.variables).filter(
    ([key]) => !CORE_CHARACTER_VARIABLE_KEYS.has(key) && key !== specialVar,
  );
}

export function getEntityCounterValue(entity: EntityState): number | undefined {
  const varName = entity.definition.visibleVarName;
  return varName ? entity.variables[varName] : undefined;
}

// ---------------------------------------------------------------------------
// Rules & array utilities
// ---------------------------------------------------------------------------

const WEAPON_TAG_SET: ReadonlySet<string> = new Set(WEAPON_TAGS);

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

export const CHARACTER_FORM_GROUPS: readonly (readonly number[])[] = [
  [1211, 1212],
  [2102, 6301],
  [2602, 6601, 6602, 6603, 6604],
  [1116, 6605],
  [1317, 6606],
];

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
  return tags.find((tag) => WEAPON_TAG_SET.has(tag));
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
): {
  readonly index: number;
  readonly category: ConflictEquipmentCategory;
} | null {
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

const AREA_ENTITY_TYPES: Readonly<
  Record<PlayerEntityArea, EntityDefinition["type"]>
> = {
  supports: "support",
  summons: "summon",
  combatStatuses: "combatStatus",
};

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
      entity.definition.type === "status" &&
      targetCharacter.variables.alive !== 0
    );
  }

  if (destination.kind === "characterEntities") {
    if (
      item.kind !== "entity" ||
      isSameEntityListTarget(item.target, destination)
    ) {
      return false;
    }
    const targetCharacter = getCharacter(state, destination.characterId);
    const entity = getEntityList(state, item.target)?.[item.index];
    if (!targetCharacter || !entity) {
      return false;
    }
    if (entity.definition.type === "equipment") {
      return canEquipToCharacter(entity, targetCharacter).ok;
    }
    return (
      item.target.kind === "characterEntities" &&
      entity.definition.type === "status" &&
      targetCharacter.variables.alive !== 0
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

// ---------------------------------------------------------------------------
// Domain mutations
// ---------------------------------------------------------------------------

function resolveEntityList(
  draft: MutableDraft<GameState>,
  target: EntityListTarget,
): {
  readonly list: MutableDraft<EntityState>[];
  readonly limit?: number;
} | null {
  if (target.kind === "characterEntities") {
    const character = getCharacter(draft, target.characterId);
    return character ? { list: character.entities } : null;
  }
  return {
    list: draft.players[target.who][target.area],
    limit: getEntityListLimit(draft, target),
  };
}

function isPlainRecord(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function swapExtensionTuples(rawSchema: unknown, value: unknown): unknown {
  if (!isPlainRecord(rawSchema)) {
    return value;
  }
  if (
    rawSchema.type === "array" &&
    Array.isArray(rawSchema.prefixItems) &&
    rawSchema.prefixItems.length === 2 &&
    Array.isArray(value) &&
    value.length === 2
  ) {
    return [
      swapExtensionTuples(rawSchema.prefixItems[1], value[1]),
      swapExtensionTuples(rawSchema.prefixItems[0], value[0]),
    ];
  }
  if (
    rawSchema.type === "object" &&
    isPlainRecord(rawSchema.properties) &&
    isPlainRecord(value)
  ) {
    const props = rawSchema.properties;
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        key in props ? swapExtensionTuples(props[key], child) : child,
      ]),
    );
  }
  return value;
}

/** Allocate a fresh unique ID strictly below all existing state IDs (including removed entities). */
export function allocateNextId(draft: MutableDraft<GameState>): number {
  const minExisting = walkGameStates(draft, { includeRemoved: true }).reduce(
    (min, item) => Math.min(min, item.id),
    0,
  );
  const nextId = Math.min(draft.iterators.id, minExisting - 1);
  draft.iterators.id = nextId - 1;
  return nextId;
}

export function replaceCharacter(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  characterIndex: number,
  definition: CharacterDefinition,
): void {
  if (characterIndex < 0 || characterIndex >= 3) {
    return;
  }
  const player = draft.players[who];
  const existing = player.characters[characterIndex];
  const hadActive = player.characters.some(
    (character) => character?.id === player.activeCharacterId,
  );
  const validEntities = filterValidCharacterEntities(
    existing?.entities ?? [],
    definition,
  );
  const nextCharacter = createCharacterState(definition, allocateNextId(draft));
  player.characters[characterIndex] = {
    ...nextCharacter,
    entities: validEntities,
  } as MutableDraft<CharacterState>;
  if (!hadActive || existing?.id === player.activeCharacterId) {
    player.activeCharacterId = nextCharacter.id;
  }
}

/**
 * Replace `player.roundSkillLog` with a fresh Map instance so Solid 2.0 store
 * tracks key/value changes without mutating existing Map instances in-place.
 */
export function updateRoundSkillLog(
  player: MutableDraft<PlayerState>,
  mutator: (next: Map<number, number[]>) => void,
): void {
  const next = new Map(player.roundSkillLog);
  mutator(next);
  player.roundSkillLog = next;
}

export function transformCharacterDefinition(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  characterIndex: number,
  definition: CharacterDefinition,
): void {
  const player = draft.players[who];
  const character = player.characters[characterIndex];
  if (!character) {
    return;
  }
  const previousDefId = character.definition.id;
  character.definition = definition as MutableDraft<CharacterDefinition>;
  Object.entries(definition.varConfigs).forEach(([key, config]) => {
    if (!(key in character.variables)) {
      character.variables[key] = config.initialValue;
    }
  });
  if (
    previousDefId !== definition.id &&
    player.roundSkillLog.has(previousDefId)
  ) {
    updateRoundSkillLog(player, (next) => {
      const previousSkills = next.get(previousDefId) ?? [];
      next.delete(previousDefId);
      const existing = next.get(definition.id) ?? [];
      next.set(definition.id, [...existing, ...previousSkills]);
    });
  }
}

export function removeCharacter(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  characterIndex: number,
): boolean {
  const player = draft.players[who];
  const existing = player.characters[characterIndex];
  if (!existing) {
    return false;
  }
  (player.characters as (CharacterState | null)[])[characterIndex] = null;
  if (player.activeCharacterId === existing.id) {
    const nextActive =
      player.characters.find((ch) => ch && ch.variables.alive !== 0) ??
      player.characters.find((ch) => Boolean(ch));
    player.activeCharacterId = nextActive ? nextActive.id : 0;
  }
  return true;
}

export function swapCharacters(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  fromIndex: number,
  toIndex: number,
): boolean {
  const characters = draft.players[who].characters as (CharacterState | null)[];
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= 3 ||
    toIndex >= 3 ||
    !characters[fromIndex]
  ) {
    return false;
  }
  const requiredLength = Math.max(fromIndex, toIndex) + 1;
  if (characters.length < requiredLength) {
    characters.push(
      ...Array.from(
        { length: requiredLength - characters.length },
        () => null,
      ),
    );
  }
  const temp = characters[fromIndex];
  characters[fromIndex] = characters[toIndex];
  characters[toIndex] = temp;
  return true;
}

export function defeatCharacter(
  draft: MutableDraft<GameState>,
  characterId: number,
): boolean {
  const target = getCharacter(draft, characterId);
  if (!target) {
    return false;
  }
  target.variables.health = 0;
  const energyKey = target.definition.specialEnergy?.variableName ?? "energy";
  target.variables[energyKey] = 0;
  target.variables.aura = Aura.None;
  target.variables.alive = 0;
  target.entities = [];
  draft.players.forEach((player) => {
    if (player.activeCharacterId === characterId) {
      const survivor = player.characters.find(
        (ch) => ch && ch.id !== characterId && ch.variables.alive !== 0,
      );
      if (survivor) {
        player.activeCharacterId = survivor.id;
      }
    }
  });
  return true;
}

export function reviveCharacter(
  draft: MutableDraft<GameState>,
  characterId: number,
): boolean {
  const target = getCharacter(draft, characterId);
  if (!target || target.variables.alive !== 0) {
    return false;
  }
  target.variables.health = Math.max(1, target.variables.health);
  target.variables.alive = 1;
  draft.players.forEach((player) => {
    if (!player.characters.some((ch) => ch?.id === target.id)) {
      return;
    }
    const activeChar = player.characters.find(
      (ch) => ch?.id === player.activeCharacterId,
    );
    if (!activeChar || activeChar.variables.alive === 0) {
      player.activeCharacterId = target.id;
    }
  });
  return true;
}

export function addEntity(
  draft: MutableDraft<GameState>,
  target: EntityListTarget,
  definition: EntityDefinition,
  position: "start" | "end" = "end",
): EntityState | null {
  const resolved = resolveEntityList(draft, target);
  if (
    !resolved ||
    (typeof resolved.limit === "number" &&
      resolved.list.length >= resolved.limit)
  ) {
    return null;
  }
  const nextEntity = createEntityState(
    definition,
    allocateNextId(draft),
  ) as MutableDraft<EntityState>;
  if (position === "start") {
    resolved.list.unshift(nextEntity);
  } else {
    resolved.list.push(nextEntity);
  }
  return nextEntity;
}

export function cloneEntity(
  draft: MutableDraft<GameState>,
  target: EntityListTarget,
  index: number,
): EntityState | null {
  const resolved = resolveEntityList(draft, target);
  if (
    !resolved ||
    index < 0 ||
    index >= resolved.list.length ||
    (typeof resolved.limit === "number" &&
      resolved.list.length >= resolved.limit)
  ) {
    return null;
  }
  const cloned = cloneEntityState(resolved.list[index], () =>
    allocateNextId(draft),
  ) as MutableDraft<EntityState>;
  resolved.list.splice(index + 1, 0, cloned);
  return cloned;
}

export function removeEntity(
  draft: MutableDraft<GameState>,
  target: EntityListTarget,
  index: number,
): boolean {
  const resolved = resolveEntityList(draft, target);
  if (resolved && index >= 0 && index < resolved.list.length) {
    resolved.list.splice(index, 1);
    return true;
  }
  return false;
}

export function moveEntity(
  draft: MutableDraft<GameState>,
  from: EntityListTarget,
  fromIndex: number,
  to: EntityListTarget,
  toIndex?: number,
): boolean {
  const source = resolveEntityList(draft, from);
  if (!source || fromIndex < 0 || fromIndex >= source.list.length) {
    return false;
  }
  if (isSameEntityListTarget(from, to)) {
    const targetIndex = Math.max(
      0,
      Math.min(source.list.length - 1, toIndex ?? fromIndex),
    );
    if (targetIndex === fromIndex) {
      return false;
    }
    const [moved] = source.list.splice(fromIndex, 1);
    source.list.splice(targetIndex, 0, moved);
    return true;
  }
  const dest = resolveEntityList(draft, to);
  if (
    !dest ||
    (typeof dest.limit === "number" && dest.list.length >= dest.limit)
  ) {
    return false;
  }
  const [moved] = source.list.splice(fromIndex, 1);
  if (typeof toIndex === "number") {
    const insertAt = Math.max(0, Math.min(dest.list.length, toIndex));
    dest.list.splice(insertAt, 0, moved);
  } else {
    dest.list.push(moved);
  }
  return true;
}

export function equipEntityToCharacter(
  draft: MutableDraft<GameState>,
  from: EntityListTarget,
  fromIndex: number,
  who: PlayerIndex,
  characterIndex: number,
  replaceExisting: boolean,
): boolean {
  const source = resolveEntityList(draft, from);
  const destination = draft.players[who].characters[characterIndex];
  const item = source?.list[fromIndex];
  if (
    !source ||
    !destination ||
    !item ||
    !canEquipToCharacter(item, destination).ok
  ) {
    return false;
  }
  source.list.splice(fromIndex, 1);
  if (replaceExisting) {
    const conflict = findExistingCategoryConflict(
      destination.entities,
      item.definition,
    );
    if (conflict) {
      destination.entities.splice(conflict.index, 1);
    }
  }
  destination.entities.push(item);
  return true;
}

export function addAttachment(
  draft: MutableDraft<GameState>,
  entityId: number,
  definition: AttachmentDefinition,
): AttachmentState | null {
  const entity = getEntity(draft, entityId);
  if (!entity) {
    return null;
  }
  const attachment = createAttachmentState(
    definition,
    allocateNextId(draft),
  ) as MutableDraft<AttachmentState>;
  entity.attachments.push(attachment);
  return attachment;
}

export function removeAttachment(
  draft: MutableDraft<GameState>,
  entityId: number,
  index: number,
): void {
  const entity = getEntity(draft, entityId);
  if (entity && index >= 0 && index < entity.attachments.length) {
    entity.attachments.splice(index, 1);
  }
}

export function reorderAttachment(
  draft: MutableDraft<GameState>,
  entityId: number,
  fromIndex: number,
  toIndex: number,
): void {
  const entity = getEntity(draft, entityId);
  if (!entity || fromIndex < 0 || fromIndex >= entity.attachments.length) {
    return;
  }
  const targetIndex = Math.max(
    0,
    Math.min(entity.attachments.length - 1, toIndex),
  );
  if (targetIndex === fromIndex) {
    return;
  }
  const [moved] = entity.attachments.splice(fromIndex, 1);
  entity.attachments.splice(targetIndex, 0, moved);
}

export function setDiceCount(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  diceType: EditableDiceType,
  nextCount: number,
): void {
  const player = draft.players[who];
  const target = Math.max(0, Math.trunc(nextCount));
  const current = player.dice.filter((dice) => dice === diceType).length;

  if (target > current) {
    const space = Math.max(0, draft.config.maxDiceCount - player.dice.length);
    const actualAdd = Math.min(target - current, space);
    player.dice.push(...Array.from({ length: actualAdd }, () => diceType));
    return;
  }
  if (target < current) {
    const toRemove = current - target;
    const removed = { count: 0 };
    player.dice = player.dice.filter((dice) => {
      if (dice === diceType && removed.count < toRemove) {
        removed.count += 1;
        return false;
      }
      return true;
    });
  }
}

export function setDicePreset(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  dice: readonly EditableDiceType[],
): void {
  draft.players[who].dice = dice.slice(0, Math.max(0, draft.config.maxDiceCount));
}

export function rollRandomDice(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  count = 8,
): void {
  const targetCount = Math.min(
    Math.max(0, Math.trunc(count)),
    Math.max(0, draft.config.maxDiceCount),
  );
  setDicePreset(
    draft,
    who,
    sortDiceList(
      Array.from(
        { length: targetCount },
        () => DICE_OPTIONS[Math.floor(Math.random() * DICE_OPTIONS.length)],
      ),
    ),
  );
}

export function importDeck(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  deck: ParsedDeckCode,
  options: {
    readonly importCharacters: boolean;
    readonly importInitialPile: boolean;
    readonly importPile: boolean;
  },
): void {
  const player = draft.players[who];
  if (options.importCharacters) {
    player.characters = deck.characters
      .map((id) => draft.data.characters.get(id))
      .filter((def): def is MutableDraft<CharacterDefinition> => Boolean(def))
      .map(
        (def) =>
          createCharacterState(
            def,
            allocateNextId(draft),
          ) as MutableDraft<CharacterState>,
      );
    if (player.characters.length > 0) {
      player.activeCharacterId = player.characters[0].id;
    }
  }
  const cardDefs = sortImportedCards(
    deck.cards
      .map((id) => draft.data.entities.get(id))
      .filter((def): def is MutableDraft<EntityDefinition> => Boolean(def)),
  );
  if (options.importInitialPile) {
    player.initialPile = cardDefs;
  }
  if (options.importPile) {
    player.pile = cardDefs.map(
      (def) =>
        createEntityState(
          def,
          allocateNextId(draft),
        ) as MutableDraft<EntityState>,
    );
  }
}

export function syncPileFromInitialPile(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
): void {
  const player = draft.players[who];
  player.pile = player.initialPile.map(
    (def) =>
      createEntityState(
        def,
        allocateNextId(draft),
      ) as MutableDraft<EntityState>,
  );
}

export function syncInitialPileFromPile(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
): void {
  const player = draft.players[who];
  player.initialPile = player.pile.map((entity) => entity.definition);
}

export function prepareNewRound(draft: MutableDraft<GameState>): void {
  const maxRound = Math.max(1, draft.config.maxRoundsCount - 1);
  draft.roundNumber = Math.min(maxRound, draft.roundNumber + 1);
  draft.prevPhase = "end";
  draft.phase = "roll";
  draft.players.forEach((player) => {
    player.declaredEnd = false;
    player.hasDefeated = false;
    player.canCharged = false;
    player.plungingStatus = PlungingStatus.NONE;
    player.skipNextTurn = false;
    player.defeatedSwitching = false;
    player.roundSkillLog = new Map();
    player.phaseDamageLog = [];
    player.phaseReactionLog = [];
  });
}

export function swapPlayers(draft: MutableDraft<GameState>): void {
  const [p0, p1] = draft.players;
  p1.who = 0;
  p0.who = 1;
  draft.players = [p1, p0];
  draft.currentTurn = draft.currentTurn === 0 ? 1 : 0;
  draft.config.hostWho = draft.config.hostWho === 0 ? 1 : 0;
  draft.extensions.forEach((extension) => {
    extension.state = swapExtensionTuples(
      extension.definition.schema,
      extension.state,
    );
  });
}

export function clearBattlefield(
  draft: MutableDraft<GameState>,
  who?: PlayerIndex,
): void {
  const targets: readonly PlayerIndex[] =
    typeof who === "number" ? [who] : [0, 1];
  targets.forEach((index) => {
    const player = draft.players[index];
    player.combatStatuses = [];
    player.supports = [];
    player.summons = [];
    player.characters.forEach((character) => {
      if (character) {
        character.entities = [];
      }
    });
  });
}

export function healAllCharacters(
  draft: MutableDraft<GameState>,
  who?: PlayerIndex,
): void {
  const targets: readonly PlayerIndex[] =
    typeof who === "number" ? [who] : [0, 1];
  targets.forEach((index) => {
    draft.players[index].characters.forEach((character) => {
      if (character && character.variables.alive !== 0) {
        character.variables.health = character.variables.maxHealth;
      }
    });
  });
}

export function fillAllEnergy(
  draft: MutableDraft<GameState>,
  who?: PlayerIndex,
): void {
  const targets: readonly PlayerIndex[] =
    typeof who === "number" ? [who] : [0, 1];
  targets.forEach((index) => {
    draft.players[index].characters.forEach((character) => {
      if (!character || character.variables.alive === 0) {
        return;
      }
      const info = getCharacterEnergy(character);
      if (info.max > 0) {
        character.variables[info.variableName] = info.max;
      }
    });
  });
}

export function drawTopCard(
  draft: MutableDraft<GameState>,
  who: PlayerIndex,
  count = 1,
): void {
  const player = draft.players[who];
  const space = Math.max(0, draft.config.maxHandsCount - player.hands.length);
  const drawCount = Math.min(
    Math.max(0, Math.trunc(count)),
    player.pile.length,
    space,
  );
  if (drawCount > 0) {
    player.hands.push(...player.pile.splice(0, drawCount));
  }
}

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

import { DEFAULT_ASSETS_MANAGER, getNameSync } from "@gi-tcg/assets-manager";
import type {
  AttachmentDefinition,
  AttachmentState,
  CharacterDefinition,
  EntityDefinition,
  EntityState,
  EntityType,
  GameData,
  GameState,
  InitiativeSkillDefinition,
} from "@gi-tcg/core";
import {
  createTranslator,
  formatCharacterTagLabel,
  formatEntityTypeLabel,
  formatTagLabel,
  localeToAssetLanguage,
  type Locale,
  type Translator,
} from "../i18n";
import {
  DICE_META,
  EDITABLE_DICE_SET,
  getDiceLabel as getDiceLabelByTranslator,
  type EditableDiceType,
} from "./constants";
import { getBaseCharacterId, getRelatedCharacterIdFromEntityId } from "./ops";
import type {
  AssetOption,
  DeckParseResult,
  EditorCatalog,
  InitiativeSkillOption,
  LoosePlayerState,
} from "./types";

const UI_ASSET_URL_BASE = "https://ui-assets.piovium.org/";

export function getSafeName(id: number, locale: Locale = "zh-CN"): string {
  const localized = getNameSync(localeToAssetLanguage(locale), id);
  if (localized) {
    return localized;
  }
  const fallback = DEFAULT_ASSETS_MANAGER.getNameSync(id);
  if (fallback) {
    return fallback;
  }
  return createTranslator(locale)("unnamedEntity", { id });
}

export function buildSearch(name: string, id: number): string {
  return `${name} ${id}`.toLowerCase();
}

export function matchesSearch(
  option: AssetOption<unknown>,
  query: string,
): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  return normalized.split(/\s+/).every((token) => option.search.includes(token));
}

export function getImageUrl(
  definition: { readonly id: number },
  mode: "card" | "icon" = "card",
): string {
  return DEFAULT_ASSETS_MANAGER.getImageUrlSync(definition.id, {
    type: mode === "card" ? "cardFace" : "icon",
    thumbnail: mode === "icon",
  });
}

export function getDiceIconUrl(type: number): string | undefined {
  if (!EDITABLE_DICE_SET.has(type)) {
    return undefined;
  }
  return `${UI_ASSET_URL_BASE}Dice${DICE_META[type as EditableDiceType].colorName}S.svg.webp`;
}

export function getDiceLabel(type: number, locale: Locale = "zh-CN"): string {
  return getDiceLabelByTranslator(type, createTranslator(locale));
}

export function decodeDeckShareCode(code: string) {
  return DEFAULT_ASSETS_MANAGER.decode(code.trim());
}

export function parseDeckShareCode(
  code: string,
  data: GameData,
  options?: {
    readonly validateCharacters?: boolean;
    readonly validateCards?: boolean;
  },
): DeckParseResult {
  const validateCharacters = options?.validateCharacters ?? true;
  const validateCards = options?.validateCards ?? true;
  try {
    const decoded = decodeDeckShareCode(code);
    if (decoded.characters.length !== 3) {
      return { ok: false, error: { kind: "invalidCharacterCount" } };
    }
    const [c0, c1, c2] = decoded.characters;
    if (validateCharacters) {
      const unknownCharacter = decoded.characters.find(
        (id) => !data.characters.has(id),
      );
      if (typeof unknownCharacter !== "undefined") {
        return {
          ok: false,
          error: { kind: "unknownCharacter", id: unknownCharacter },
        };
      }
    }
    if (validateCards) {
      const unknownCard = decoded.cards.find((id) => !data.entities.has(id));
      if (typeof unknownCard !== "undefined") {
        return { ok: false, error: { kind: "unknownCard", id: unknownCard } };
      }
    }
    return {
      ok: true,
      value: { characters: [c0, c1, c2], cards: decoded.cards },
    };
  } catch (error) {
    return {
      ok: false,
      error: {
        kind: "invalidShareCode",
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

export type DeckEncodeResult =
  | { readonly ok: true; readonly code: string }
  | { readonly ok: false; readonly reason: "incompleteCharacters" }
  | {
      readonly ok: false;
      readonly reason: "invalidCardCount";
      readonly count: number;
    }
  | {
      readonly ok: false;
      readonly reason: "encodeFailed";
      readonly message: string;
    };

export function encodePlayerDeckShareCode(
  player: LoosePlayerState,
  source: "initialPile" | "currentCards",
): DeckEncodeResult {
  const characters = player.characters
    .filter((character) => character !== null)
    .map((character) => character.definition.id);
  if (characters.length !== 3) {
    return { ok: false, reason: "incompleteCharacters" };
  }
  const cards =
    source === "initialPile"
      ? player.initialPile.map((definition) => definition.id)
      : [...player.pile, ...player.hands].map((entity) => entity.definition.id);
  if (cards.length !== 30) {
    return { ok: false, reason: "invalidCardCount", count: cards.length };
  }
  try {
    return {
      ok: true,
      code: DEFAULT_ASSETS_MANAGER.encode({ characters, cards }),
    };
  } catch (error) {
    return {
      ok: false,
      reason: "encodeFailed",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

function compareLocaleNames(left: string, right: string, locale: Locale) {
  return left.localeCompare(right, locale === "zh-CN" ? "zh-Hans-CN" : "en");
}

function sortOptions<T>(
  options: readonly AssetOption<T>[],
  locale: Locale,
): AssetOption<T>[] {
  return options.toSorted((left, right) => {
    const nameCompare = compareLocaleNames(left.name, right.name, locale);
    return nameCompare === 0 ? left.id - right.id : nameCompare;
  });
}

function getEntitySortPriority(
  id: number,
  baseCharacterIds: ReadonlySet<number>,
) {
  if ((id >= 100 && id <= 999) || id === 303300) {
    return 0;
  }
  if ((id >= 100000 && id <= 999999) || (id >= 1000000 && id <= 9999999)) {
    const relatedCharacterId = getRelatedCharacterIdFromEntityId(id);
    if (relatedCharacterId !== null) {
      if (baseCharacterIds.has(getBaseCharacterId(relatedCharacterId))) {
        return String(id)[0] === "1" ? 1 : 2;
      }
      return 4;
    }
    if (String(id)[0] === "3") {
      return 3;
    }
  }
  return 4;
}

function sortEntityOptions(
  options: readonly AssetOption<EntityDefinition>[],
  baseCharacterIds: ReadonlySet<number>,
  locale: Locale,
): AssetOption<EntityDefinition>[] {
  return options.toSorted((left, right) => {
    const priorityCompare =
      getEntitySortPriority(left.id, baseCharacterIds) -
      getEntitySortPriority(right.id, baseCharacterIds);
    if (priorityCompare !== 0) {
      return priorityCompare;
    }
    const nameCompare = compareLocaleNames(left.name, right.name, locale);
    return nameCompare === 0 ? left.id - right.id : nameCompare;
  });
}

export function getDefinitionName(
  definition: { readonly id: number } | undefined,
  locale: Locale = "zh-CN",
): string {
  if (!definition) {
    return createTranslator(locale)("unknown");
  }
  return getSafeName(definition.id, locale);
}

export function getDefinitionTypeLabel(
  definition: { readonly type: EntityType | "character" | "attachment" },
  t: Translator,
): string {
  if (definition.type === "character") {
    return t("defType.character");
  }
  if (definition.type === "attachment") {
    return t("defType.attachment");
  }
  return formatEntityTypeLabel(definition.type, t);
}

export function getEntityVisibleVarBadges(
  entity: EntityState | AttachmentState,
): string[] {
  const varName = entity.definition.visibleVarName;
  if (!varName) {
    return [];
  }
  return [`${varName} = ${entity.variables[varName]}`];
}

export function getCharacterTagSummary(
  definition: Pick<CharacterDefinition, "tags">,
  t: Translator,
): string {
  return definition.tags
    .map((tag) => formatCharacterTagLabel(tag, t))
    .filter((label) => label.length > 0)
    .slice(0, 2)
    .join(" · ");
}

export interface BaseEditorCatalog {
  readonly characters: readonly AssetOption<CharacterDefinition>[];
  readonly attachments: readonly AssetOption<AttachmentDefinition>[];
  readonly initiativeSkillsByCharacterId: ReadonlyMap<
    number,
    readonly InitiativeSkillOption[]
  >;
  readonly allInitiativeSkills: readonly InitiativeSkillOption[];
  readonly combatStatusOptions: readonly AssetOption<EntityDefinition>[];
  readonly statusOptions: readonly AssetOption<EntityDefinition>[];
  readonly equipmentOptions: readonly AssetOption<EntityDefinition>[];
  readonly supportOptions: readonly AssetOption<EntityDefinition>[];
  readonly summonOptions: readonly AssetOption<EntityDefinition>[];
  readonly eventCardOptions: readonly AssetOption<EntityDefinition>[];
}

export function buildBaseEditorCatalog(
  data: GameData,
  locale: Locale = "zh-CN",
): BaseEditorCatalog {
  const t = createTranslator(locale);

  const characters = sortOptions(
    Array.from(data.characters.values(), (definition) => {
      const name = getSafeName(definition.id, locale);
      const tagLabels = definition.tags
        .map((tag) => formatCharacterTagLabel(tag, t))
        .join(" ");
      return {
        id: definition.id,
        name,
        search: buildSearch(`${name} ${tagLabels}`, definition.id),
        definition,
      };
    }),
    locale,
  );

  const attachments = sortOptions(
    Array.from(data.attachments.values(), (definition) => {
      const name = getSafeName(definition.id, locale);
      return {
        id: definition.id,
        name,
        search: buildSearch(name, definition.id),
        definition,
      };
    }),
    locale,
  );

  const entityOptions = Array.from(data.entities.values(), (definition) => {
    const name = getSafeName(definition.id, locale);
    const tagLabels = definition.tags
      .map((tag) => formatTagLabel(tag, t))
      .join(" ");
    return {
      id: definition.id,
      name,
      search: buildSearch(
        `${name} ${formatEntityTypeLabel(definition.type, t)} ${tagLabels}`,
        definition.id,
      ),
      definition,
    };
  });

  const groupedEntities = Object.groupBy(
    entityOptions,
    (option) => option.definition.type,
  );

  const initiativeSkillsByCharacterId = new Map<
    number,
    readonly InitiativeSkillOption[]
  >(
    Array.from(data.characters.values(), (definition) => {
      const skills = definition.skills
        .filter(
          (skill): skill is InitiativeSkillDefinition =>
            "triggerOn" in skill && skill.triggerOn === "initiative",
        )
        .map((skill) => {
          const name = getSafeName(skill.id, locale);
          return {
            id: skill.id,
            name,
            search: buildSearch(name, skill.id),
            definition: { id: definition.id },
            skill,
          };
        })
        .toSorted((left, right) =>
          compareLocaleNames(left.name, right.name, locale),
        );
      return [definition.id, skills] as const;
    }),
  );

  const allInitiativeSkills = Array.from(
    initiativeSkillsByCharacterId.values(),
  )
    .flatMap((skills) => skills)
    .toSorted((left, right) => {
      const nameCompare = compareLocaleNames(left.name, right.name, locale);
      return nameCompare === 0 ? left.id - right.id : nameCompare;
    });

  return {
    characters,
    attachments,
    initiativeSkillsByCharacterId,
    allInitiativeSkills,
    combatStatusOptions: groupedEntities.combatStatus ?? [],
    statusOptions: groupedEntities.status ?? [],
    equipmentOptions: groupedEntities.equipment ?? [],
    supportOptions: groupedEntities.support ?? [],
    summonOptions: groupedEntities.summon ?? [],
    eventCardOptions: groupedEntities.eventCard ?? [],
  };
}

export function prioritizeEditorCatalog(
  base: BaseEditorCatalog,
  characterDefinitionIds: ReadonlySet<number>,
  locale: Locale = "zh-CN",
): EditorCatalog {
  const baseCharacterIds = new Set(
    Array.from(characterDefinitionIds, getBaseCharacterId),
  );
  return {
    characters: base.characters,
    attachments: base.attachments,
    entitiesByType: {
      combatStatus: sortEntityOptions(
        base.combatStatusOptions,
        baseCharacterIds,
        locale,
      ),
      status: sortEntityOptions(base.statusOptions, baseCharacterIds, locale),
      equipment: sortEntityOptions(
        base.equipmentOptions,
        baseCharacterIds,
        locale,
      ),
      support: sortEntityOptions(base.supportOptions, baseCharacterIds, locale),
      summon: sortEntityOptions(base.summonOptions, baseCharacterIds, locale),
      eventCard: sortEntityOptions(
        base.eventCardOptions,
        baseCharacterIds,
        locale,
      ),
      cardEntities: sortEntityOptions(
        [
          ...base.supportOptions,
          ...base.equipmentOptions,
          ...base.eventCardOptions,
        ],
        baseCharacterIds,
        locale,
      ),
      characterEntities: sortEntityOptions(
        [...base.statusOptions, ...base.equipmentOptions],
        baseCharacterIds,
        locale,
      ),
    },
    initiativeSkillsByCharacterId: base.initiativeSkillsByCharacterId,
    allInitiativeSkills: base.allInitiativeSkills,
  };
}

export function buildEditorCatalog(
  state: GameState,
  locale: Locale = "zh-CN",
): EditorCatalog {
  const characterDefinitionIds = new Set(
    state.players.flatMap((player) =>
      player.characters
        .filter((character) => Boolean(character))
        .map((character) => character.definition.id),
    ),
  );
  return prioritizeEditorCatalog(
    buildBaseEditorCatalog(state.data, locale),
    characterDefinitionIds,
    locale,
  );
}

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
import { createTranslator, type Locale, type Translator } from "../i18n";
import { buildSearch, getSafeName } from "./assets";
import { getCharacterTagLabel, getEntityTypeLabel } from "./constants";
import { getRelatedCharacterIdFromEntityId } from "./rules";
import type {
  AssetOption,
  EditorCatalog,
  InitiativeSkillOption,
} from "./types";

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
  characterDefinitionIds: ReadonlySet<number>,
): number {
  if ((id >= 100 && id <= 999) || id === 303300) {
    return 0;
  }
  if ((id >= 100000 && id <= 999999) || (id >= 1000000 && id <= 9999999)) {
    const relatedCharacterId = getRelatedCharacterIdFromEntityId(id);
    if (relatedCharacterId !== null) {
      if (characterDefinitionIds.has(relatedCharacterId)) {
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
  characterDefinitionIds: ReadonlySet<number>,
  locale: Locale,
): AssetOption<EntityDefinition>[] {
  return options.toSorted((left, right) => {
    const priorityCompare =
      getEntitySortPriority(left.id, characterDefinitionIds) -
      getEntitySortPriority(right.id, characterDefinitionIds);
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
  return getEntityTypeLabel(definition.type, t);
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
    .map((tag) => getCharacterTagLabel(tag, t))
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
    data.characters
      .values()
      .map((definition) => {
        const name = getSafeName(definition.id, locale);
        return {
          id: definition.id,
          name,
          search: buildSearch(name, definition.id),
          definition,
        };
      })
      .toArray(),
    locale,
  );

  const attachments = sortOptions(
    data.attachments
      .values()
      .map((definition) => {
        const name = getSafeName(definition.id, locale);
        return {
          id: definition.id,
          name,
          search: buildSearch(name, definition.id),
          definition,
        };
      })
      .toArray(),
    locale,
  );

  const entityOptions = data.entities
    .values()
    .map((definition) => {
      const name = getSafeName(definition.id, locale);
      return {
        id: definition.id,
        name,
        search: buildSearch(
          `${name} ${getEntityTypeLabel(definition.type, t)}`,
          definition.id,
        ),
        definition,
      };
    })
    .toArray();

  const groupedEntities = Object.groupBy(
    entityOptions,
    (option) => option.definition.type,
  );

  const initiativeSkillsByCharacterId = new Map<
    number,
    InitiativeSkillOption[]
  >();

  for (const definition of data.characters.values()) {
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
        };
      })
      .toSorted((left, right) => compareLocaleNames(left.name, right.name, locale));

    initiativeSkillsByCharacterId.set(definition.id, skills);
  }

  const allInitiativeSkills = initiativeSkillsByCharacterId
    .values()
    .flatMap((skills) => skills)
    .toArray()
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
  return {
    characters: base.characters,
    attachments: base.attachments,
    entitiesByType: {
      combatStatus: sortEntityOptions(
        base.combatStatusOptions,
        characterDefinitionIds,
        locale,
      ),
      status: sortEntityOptions(
        base.statusOptions,
        characterDefinitionIds,
        locale,
      ),
      equipment: sortEntityOptions(
        base.equipmentOptions,
        characterDefinitionIds,
        locale,
      ),
      support: sortEntityOptions(
        base.supportOptions,
        characterDefinitionIds,
        locale,
      ),
      summon: sortEntityOptions(
        base.summonOptions,
        characterDefinitionIds,
        locale,
      ),
      eventCard: sortEntityOptions(
        base.eventCardOptions,
        characterDefinitionIds,
        locale,
      ),
      cardEntities: sortEntityOptions(
        [
          ...base.supportOptions,
          ...base.equipmentOptions,
          ...base.eventCardOptions,
        ],
        characterDefinitionIds,
        locale,
      ),
      characterEntities: sortEntityOptions(
        [...base.statusOptions, ...base.equipmentOptions],
        characterDefinitionIds,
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

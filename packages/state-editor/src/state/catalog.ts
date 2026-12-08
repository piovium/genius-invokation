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
  AttachmentState,
  CharacterDefinition,
  EntityDefinition,
  EntityState,
  EntityType,
  GameState,
  InitiativeSkillDefinition,
} from "@gi-tcg/core";
import { createTranslator, type Locale, type Translator } from "../i18n";
import { buildSearch, getSafeName } from "./assets";
import { getCharacterTagLabel, getEntityTypeLabel } from "./constants";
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
  return [...options].sort((left, right) => {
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
  if (id >= 100000 && id <= 999999) {
    const idText = String(id);
    const prefix = idText[0];
    if (prefix === "1" || prefix === "2") {
      const relatedCharacterId = Number(idText.slice(1, 5));
      if (characterDefinitionIds.has(relatedCharacterId)) {
        return prefix === "1" ? 1 : 2;
      }
      return 4;
    }
    if (prefix === "3") {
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
  return [...options].sort((left, right) => {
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
  definition: { readonly type: string },
  t: Translator,
): string {
  if (definition.type === "character") {
    return t("defType.character");
  }
  if (definition.type === "attachment") {
    return t("defType.attachment");
  }
  return getEntityTypeLabel(definition.type as EntityType, t);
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

export function getEntityItemDescription(
  entity: EntityState | AttachmentState,
  t: Translator,
): string {
  return t("itemIdMeta", { id: entity.id, defId: entity.definition.id });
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

export function buildEditorCatalog(
  state: GameState,
  locale: Locale = "zh-CN",
): EditorCatalog {
  const { data } = state;
  const t = createTranslator(locale);
  const characterDefinitionIds = new Set(
    state.players.flatMap((player) =>
      player.characters
        .filter((character) => Boolean(character))
        .map((character) => character.definition.id),
    ),
  );

  const characters = sortOptions(
    Array.from(data.characters.values()).map((definition) => {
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

  const attachments = sortOptions(
    Array.from(data.attachments.values()).map((definition) => {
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

  const entityOptionsByType: Record<
    EntityType,
    AssetOption<EntityDefinition>[]
  > = {
    combatStatus: [],
    status: [],
    equipment: [],
    support: [],
    summon: [],
    eventCard: [],
  };

  for (const definition of data.entities.values()) {
    const name = getSafeName(definition.id, locale);
    entityOptionsByType[definition.type].push({
      id: definition.id,
      name,
      search: buildSearch(
        `${name} ${getEntityTypeLabel(definition.type, t)}`,
        definition.id,
      ),
      definition,
    });
  }

  const initiativeSkillsByCharacterId = new Map<
    number,
    InitiativeSkillOption[]
  >();
  const allInitiativeSkills: InitiativeSkillOption[] = [];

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
      });

    initiativeSkillsByCharacterId.set(
      definition.id,
      [...skills].sort((left, right) =>
        compareLocaleNames(left.name, right.name, locale),
      ),
    );
    allInitiativeSkills.push(...skills);
  }

  allInitiativeSkills.sort((left, right) => {
    const nameCompare = compareLocaleNames(left.name, right.name, locale);
    return nameCompare === 0 ? left.id - right.id : nameCompare;
  });

  return {
    characters,
    attachments,
    entitiesByType: {
      combatStatus: sortEntityOptions(
        entityOptionsByType.combatStatus,
        characterDefinitionIds,
        locale,
      ),
      status: sortEntityOptions(
        entityOptionsByType.status,
        characterDefinitionIds,
        locale,
      ),
      equipment: sortEntityOptions(
        entityOptionsByType.equipment,
        characterDefinitionIds,
        locale,
      ),
      support: sortEntityOptions(
        entityOptionsByType.support,
        characterDefinitionIds,
        locale,
      ),
      summon: sortEntityOptions(
        entityOptionsByType.summon,
        characterDefinitionIds,
        locale,
      ),
      eventCard: sortEntityOptions(
        entityOptionsByType.eventCard,
        characterDefinitionIds,
        locale,
      ),
      cardEntities: sortEntityOptions(
        [
          ...entityOptionsByType.support,
          ...entityOptionsByType.equipment,
          ...entityOptionsByType.eventCard,
        ],
        characterDefinitionIds,
        locale,
      ),
      characterEntities: sortEntityOptions(
        [...entityOptionsByType.status, ...entityOptionsByType.equipment],
        characterDefinitionIds,
        locale,
      ),
    },
    initiativeSkillsByCharacterId,
    allInitiativeSkills,
  };
}

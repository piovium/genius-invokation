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

import type { Accessor } from "solid-js";
import type { CharacterTag, EntityTag, EntityType } from "@gi-tcg/core";
import {
  resolveTemplate,
  translator,
  type Flatten,
  type Translator as SolidTranslator,
} from "@solid-primitives/i18n";
import type {
  CharacterEnergyInfo,
  DeckImportError,
  EquipFailureReason,
} from "../state/types";
import en from "./locales/en";
import zhCN from "./locales/zh-CN";

export type Locale = "zh-CN" | "en";
export type I18nRawDictionary = typeof zhCN;
export type I18nKey = keyof Flatten<I18nRawDictionary>;
export type I18nDictionary = Record<I18nKey, string>;
export type Translator = SolidTranslator<I18nDictionary>;

const translations: Record<Locale, I18nDictionary> = {
  "zh-CN": zhCN,
  en,
};

const cachedTranslators: Record<Locale, Translator> = {
  "zh-CN": translator(() => translations["zh-CN"], resolveTemplate),
  en: translator(() => translations.en, resolveTemplate),
};

export function createEditorTranslator(locale: Accessor<Locale>): Translator {
  return translator(() => translations[locale()], resolveTemplate);
}

export function createTranslator(locale: Locale): Translator {
  return cachedTranslators[locale];
}

export function localeToAssetLanguage(locale: Locale): "CHS" | "EN" {
  return locale === "zh-CN" ? "CHS" : "EN";
}

const ENTITY_TYPE_KEYS = {
  combatStatus: "entityType.combatStatus",
  status: "entityType.status",
  equipment: "entityType.equipment",
  support: "entityType.support",
  summon: "entityType.summon",
  eventCard: "entityType.eventCard",
} as const satisfies Record<EntityType, I18nKey>;

export function formatEntityTypeLabel(
  type: EntityType,
  t: Translator,
): string {
  const key = ENTITY_TYPE_KEYS[type];
  return key ? t(key) : type;
}

const TAG_KEYS = {
  legend: "tag.legend",
  action: "tag.action",
  food: "tag.food",
  resonance: "tag.resonance",
  abyss: "tag.abyss",
  hexenzirkel: "tag.hexenzirkel",
  shield: "tag.shield",
  barrier: "tag.barrier",
  normalAsPlunging: "tag.normalAsPlunging",
  bondOfLife: "tag.bondOfLife",
  disableSkill: "tag.disableSkill",
  immuneControl: "tag.immuneControl",
  preparingSkill: "tag.preparingSkill",
  eventEffectless: "tag.eventEffectless",
  nightsoulsBlessing: "tag.nightsoulsBlessing",
  talent: "tag.talent",
  artifact: "tag.artifact",
  technique: "tag.technique",
  weapon: "tag.weapon",
  sword: "tag.sword",
  claymore: "tag.claymore",
  pole: "tag.pole",
  catalyst: "tag.catalyst",
  bow: "tag.bow",
  ally: "tag.ally",
  place: "tag.place",
  item: "tag.item",
  blessing: "tag.blessing",
  adventureSpot: "tag.adventureSpot",
} as const satisfies Record<EntityTag, I18nKey>;

export function formatTagLabel(tag: EntityTag, t: Translator): string {
  const key = TAG_KEYS[tag];
  return key ? t(key) : tag;
}

const CHARACTER_TAG_KEYS = {
  cryo: "charTag.cryo",
  hydro: "charTag.hydro",
  pyro: "charTag.pyro",
  electro: "charTag.electro",
  anemo: "charTag.anemo",
  geo: "charTag.geo",
  dendro: "charTag.dendro",
  sword: "charTag.sword",
  claymore: "charTag.claymore",
  pole: "charTag.pole",
  catalyst: "charTag.catalyst",
  bow: "charTag.bow",
  otherWeapon: "charTag.otherWeapon",
  mondstadt: "charTag.mondstadt",
  liyue: "charTag.liyue",
  inazuma: "charTag.inazuma",
  sumeru: "charTag.sumeru",
  fontaine: "charTag.fontaine",
  natlan: "charTag.natlan",
  nodkrai: "charTag.nodkrai",
  fatui: "charTag.fatui",
  eremite: "charTag.eremite",
  monster: "charTag.monster",
  hilichurl: "charTag.hilichurl",
  sacread: "charTag.sacread",
  calamity: "charTag.calamity",
  pneuma: "charTag.pneuma",
  ousia: "charTag.ousia",
} as const satisfies Record<CharacterTag, I18nKey>;

export function formatCharacterTagLabel(
  tag: CharacterTag,
  t: Translator,
): string {
  const key = CHARACTER_TAG_KEYS[tag];
  return key ? t(key) : tag;
}

export const SPECIAL_ENERGY_KEYS: Readonly<
  Record<string, "energy.fightingSpirit" | "energy.serpentsSubtlety" | undefined>
> = {
  fightingSpirit: "energy.fightingSpirit",
  serpentsSubtlety: "energy.serpentsSubtlety",
};

export function formatCharacterEnergyLabels(
  info: CharacterEnergyInfo,
  t: Translator,
): { readonly label: string; readonly maxLabel: string } {
  if (!info.isSpecial) {
    return {
      label: t("energy.default"),
      maxLabel: t("energy.defaultMax"),
    };
  }
  const key = SPECIAL_ENERGY_KEYS[info.variableName];
  const label = key ? t(key) : t("energy.specialFallback");
  return {
    label,
    maxLabel: t("energy.maxPrefix", { label }),
  };
}

export function formatEquipFailureReason(
  reason: EquipFailureReason,
  t: Translator,
): string {
  switch (reason) {
    case "notEquipment":
      return t("ruleNotEquipment");
    case "defeated":
      return t("ruleCharacterDefeated");
    case "talentRestricted":
      return t("ruleTalentRestricted");
    case "weaponMismatch":
      return t("ruleWeaponMismatch");
  }
}

export function formatDeckImportError(
  error: DeckImportError,
  t: Translator,
): string {
  switch (error.kind) {
    case "invalidShareCode":
      return error.message;
    case "invalidCharacterCount":
      return t("errInvalidCharCount");
    case "unknownCharacter":
      return t("errUnknownCharacter", { id: error.id });
    case "unknownCard":
      return t("errUnknownCard", { id: error.id });
  }
}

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

import { SPECIAL_ENERGY_KEYS } from "../state/constants";
import type {
  CharacterEnergyInfo,
  DeckImportError,
  EquipFailureReason,
  SafeIntegerTarget,
  ValidationIssue,
} from "../state/types";
import en from "./locales/en";
import zhCN from "./locales/zh-CN";

export type Locale = "zh-CN" | "en";
export type I18nKey = keyof typeof zhCN;
export type Translator = (
  key: I18nKey,
  params?: Record<string, string | number>,
) => string;

const LOCALE_STORAGE_KEY = "gi-tcg-state-editor-locale";

const DICTIONARIES: Record<Locale, Record<I18nKey, string>> = {
  "zh-CN": zhCN,
  en,
};

export function createTranslator(locale: Locale): Translator {
  const dictionary = DICTIONARIES[locale];
  return (key, params) => {
    const template = dictionary[key];
    if (!params) {
      return template;
    }
    return template.replace(/\{\{(\w+)\}\}/g, (_, paramKey: string) =>
      paramKey in params ? String(params[paramKey]) : "",
    );
  };
}

export function localeToAssetLanguage(locale: Locale): "CHS" | "EN" {
  return locale === "zh-CN" ? "CHS" : "EN";
}

export function readStoredOrDefaultLocale(): Locale {
  if (typeof window !== "undefined") {
    const stored = window.localStorage?.getItem(LOCALE_STORAGE_KEY);
    if (stored === "zh-CN" || stored === "en") {
      return stored;
    }
    const navLang = window.navigator?.language?.toLowerCase();
    if (navLang && !navLang.startsWith("zh")) {
      return "en";
    }
  }
  return "zh-CN";
}

export function persistLocale(locale: Locale) {
  if (typeof window !== "undefined") {
    window.localStorage?.setItem(LOCALE_STORAGE_KEY, locale);
  }
}

function formatSafeIntegerTarget(
  target: SafeIntegerTarget,
  t: Translator,
): string {
  switch (target.kind) {
    case "global":
      return t(target.labelKey);
    case "characterVariable":
      return t("val.charVarLabel", {
        who: target.who,
        defId: target.defId,
        id: target.id,
        key: target.key,
      });
    case "characterEntityVariable":
      return t("val.charEntityVarLabel", {
        who: target.who,
        charDefId: target.charDefId,
        charId: target.charId,
        defId: target.defId,
        id: target.id,
        key: target.key,
      });
    case "areaEntityVariable":
      return t("val.entityVarLabel", {
        who: target.who,
        defId: target.defId,
        id: target.id,
        key: target.key,
      });
  }
}

export function formatValidationIssue(
  issue: ValidationIssue,
  t: Translator,
): string {
  const { message } = issue;
  switch (message.kind) {
    case "simple":
      return t(
        message.key,
        message.params
          ? ({ ...message.params } as Record<string, string | number>)
          : undefined,
      );
    case "notSafeInteger":
      return t("val.notSafeInteger", {
        label: formatSafeIntegerTarget(message.target, t),
      });
    case "extensionType": {
      const prefix = t("val.extPrefix", { id: message.extensionId });
      const label = message.path
        ? message.path.startsWith("[")
          ? `${prefix}${message.path}`
          : `${prefix}.${message.path}`
        : prefix;
      const keyMap: Record<typeof message.expected, I18nKey> = {
        object: "val.extMustBeObject",
        array: "val.extMustBeArray",
        number: "val.extMustBeNumber",
        boolean: "val.extMustBeBoolean",
      };
      return t(keyMap[message.expected], { label });
    }
  }
}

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

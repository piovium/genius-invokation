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

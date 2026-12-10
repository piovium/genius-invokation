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

import type { GameState } from "@gi-tcg/core";
import type { Locale, Translator } from "../i18n";
import { getDefinitionName } from "./catalog";
import type { EditorSection } from "./types";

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
      const character = state.players[section.who].characters[
        section.characterIndex
      ];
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

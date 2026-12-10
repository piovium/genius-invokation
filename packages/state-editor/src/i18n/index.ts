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

import type { EditorCommand } from "../state/commands";
import type { SessionHistoryLabel } from "../state/session";
import type { SnapshotParseError } from "../state/snapshot";
import type {
  CapacityArea,
  CharacterEnergyInfo,
  DeckImportError,
  EquipFailureReason,
  GlobalIntegerField,
  SafeIntegerTarget,
  ValidationIssue,
} from "../state/types";
import en from "./locales/en";
import zhCN from "./locales/zh-CN";

const SPECIAL_ENERGY_KEYS: Readonly<
  Record<string, "energy.fightingSpirit" | "energy.serpentsSubtlety" | undefined>
> = {
  fightingSpirit: "energy.fightingSpirit",
  serpentsSubtlety: "energy.serpentsSubtlety",
} as const;

const GLOBAL_INTEGER_FIELD_KEYS = {
  randomSeed: "val.randomSeedLabel",
  randomIterator: "val.randomIterLabel",
  nextId: "val.nextIdLabel",
  roundNumber: "val.roundNumberLabel",
} as const satisfies Record<GlobalIntegerField, I18nKey>;

const CAPACITY_AREA_KEYS = {
  hands: "val.handsLimitExceeded",
  pile: "val.pileLimitExceeded",
  supports: "val.supportsLimitExceeded",
  summons: "val.summonsLimitExceeded",
  dice: "val.diceLimitExceeded",
} as const satisfies Record<CapacityArea, I18nKey>;

type ExtractPlaceholders<S extends string> =
  S extends `${string}{{${infer Key}}}${infer Rest}`
    ? Key | ExtractPlaceholders<Rest>
    : never;

type LocalePlaceholderMismatch = {
  [K in keyof typeof zhCN]: [ExtractPlaceholders<(typeof zhCN)[K]>] extends [
    ExtractPlaceholders<(typeof en)[K]>,
  ]
    ? [ExtractPlaceholders<(typeof en)[K]>] extends [
        ExtractPlaceholders<(typeof zhCN)[K]>,
      ]
      ? never
      : K
    : K;
}[keyof typeof zhCN];

export type Locale = [LocalePlaceholderMismatch] extends [never]
  ? "zh-CN" | "en"
  : never;
export type I18nKey = keyof typeof zhCN;

export type I18nParams<K extends I18nKey> = K extends unknown
  ? [ExtractPlaceholders<(typeof zhCN)[K]>] extends [never]
    ? []
    : [
        params: Readonly<
          Record<ExtractPlaceholders<(typeof zhCN)[K]>, string | number>
        >,
      ]
  : never;

export type Translator = (<K extends I18nKey>(
  key: K,
  ...args: I18nParams<K>
) => string) & {
  readonly locale: Locale;
};

const DICTIONARIES: Record<Locale, Record<I18nKey, string>> = {
  "zh-CN": zhCN,
  en,
};

function formatTemplate(
  template: string,
  params?: Readonly<Record<string, string | number>>,
): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{\{([^}]+)\}\}/g, (_, paramKey: string) =>
    paramKey in params ? String(params[paramKey]) : "",
  );
}

export function createTranslator(locale: Locale): Translator {
  const dictionary = DICTIONARIES[locale];
  return Object.assign(
    <K extends I18nKey>(key: K, ...args: I18nParams<K>) =>
      formatTemplate(dictionary[key], args[0]),
    { locale },
  );
}

/**
 * Build a stable {@link Translator} wrapper whose `.locale` and dictionary
 * track a reactive getter (such as a Solid signal/memo).
 */
export function createReactiveTranslator(getLocale: () => Locale): Translator {
  const call = <K extends I18nKey>(key: K, ...args: I18nParams<K>) =>
    formatTemplate(DICTIONARIES[getLocale()][key], args[0]);
  return Object.defineProperty(call, "locale", {
    get: getLocale,
    enumerable: true,
  }) as Translator;
}

export function localeToAssetLanguage(locale: Locale): "CHS" | "EN" {
  return locale === "zh-CN" ? "CHS" : "EN";
}

function formatSafeIntegerTarget(
  target: SafeIntegerTarget,
  t: Translator,
): string {
  switch (target.kind) {
    case "global":
      return t(GLOBAL_INTEGER_FIELD_KEYS[target.field]);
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

function formatExtensionLabel(
  extensionId: number,
  path: string,
  t: Translator,
): string {
  const prefix = t("val.extPrefix", { id: extensionId });
  if (!path) {
    return prefix;
  }
  return path.startsWith("[") ? `${prefix}${path}` : `${prefix}.${path}`;
}

export function formatValidationIssue(
  issue: ValidationIssue,
  t: Translator,
): string {
  const { message } = issue;
  switch (message.kind) {
    case "notSafeInteger":
      return t("val.notSafeInteger", {
        label: formatSafeIntegerTarget(message.target, t),
      });
    case "roundOutOfRange":
      return t("val.roundOutOfRange");
    case "unsupportedPhase":
      return t("val.unsupportedPhase", { phase: message.phase });
    case "invalidCurrentTurn":
      return t("val.invalidCurrentTurn");
    case "winnerMustBeNull":
      return t("val.winnerMustBeNull");
    case "playerWhoMismatch":
      return t("val.playerWhoMismatch", { who: message.who });
    case "characterCountInvalid":
      return t("val.characterCountInvalid", { who: message.who });
    case "activeCharacterMissing":
      return t("val.activeCharacterMissing", { who: message.who });
    case "capacityExceeded":
      return t(CAPACITY_AREA_KEYS[message.area], { who: message.who });
    case "invalidDice":
      return t("val.invalidDice", { who: message.who });
    case "invalidRoundSkillChar":
      return t("val.invalidRoundSkillChar", { who: message.who });
    case "invalidRoundSkill":
      return t("val.invalidRoundSkill", { who: message.who });
    case "invalidAura":
      return t("val.invalidAura", { who: message.who, defId: message.defId });
    case "invalidAliveFlag":
      return t("val.invalidAliveFlag", { who: message.who, defId: message.defId });
    case "duplicateIds":
      return t("val.duplicateIds");
    case "extensionType": {
      const label = formatExtensionLabel(message.extensionId, message.path, t);
      const keyMap = {
        object: "val.extMustBeObject",
        array: "val.extMustBeArray",
        number: "val.extMustBeNumber",
        boolean: "val.extMustBeBoolean",
      } as const;
      return t(keyMap[message.expected], { label });
    }
    case "extensionTupleLength": {
      const label = formatExtensionLabel(message.extensionId, message.path, t);
      return t("val.extTupleLength", {
        label,
        expected: message.expected,
        actual: message.actual,
      });
    }
    default: {
      const unreachable: never = message;
      return String(unreachable);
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

const COMMAND_LABEL_KEYS = {
  setRandomSeed: "historyCmd.setRandomSeed",
  setPhase: "historyCmd.setPhase",
  setRoundNumber: "historyCmd.setRoundNumber",
  setCurrentTurn: "historyCmd.setCurrentTurn",
  setInsufficientDiceBehavior: "historyCmd.setInsufficientDiceBehavior",
  setHostRelatedExecution: "historyCmd.setHostRelatedExecution",
  setHostWho: "historyCmd.setHostWho",
  setExtensionState: "historyCmd.setExtensionState",
  moveCharacter: "historyCmd.moveCharacter",
  setActiveCharacter: "historyCmd.setActiveCharacter",
  defeatCharacter: "historyCmd.defeatCharacter",
  reviveCharacter: "historyCmd.reviveCharacter",
  replaceCharacter: "historyCmd.replaceCharacter",
  setCharacterEnergy: "historyCmd.setCharacterEnergy",
  setCharacterAura: "historyCmd.setCharacterAura",
  addEntity: "historyCmd.addEntity",
  replaceEntity: "historyCmd.replaceEntity",
  moveEntity: "historyCmd.moveEntity",
  removeEntity: "historyCmd.removeEntity",
  transferEntity: "historyCmd.transferEntity",
  clearEntities: "historyCmd.clearEntities",
  shufflePile: "historyCmd.shufflePile",
  equipHandCardToCharacter: "historyCmd.equipHandCardToCharacter",
  setStateVariable: "historyCmd.setStateVariable",
  addAttachment: "historyCmd.addAttachment",
  replaceAttachment: "historyCmd.replaceAttachment",
  moveAttachment: "historyCmd.moveAttachment",
  removeAttachment: "historyCmd.removeAttachment",
  setDiceCount: "historyCmd.setDiceCount",
  setDice: "historyCmd.setDice",
  fillDiceType: "historyCmd.fillDiceType",
  clearDice: "historyCmd.clearDice",
  setPlayerFlag: "historyCmd.setPlayerFlag",
  setRoundSkillRows: "historyCmd.setRoundSkillRows",
  importDeck: "historyCmd.importDeck",
  swapPlayers: "historyCmd.swapPlayers",
  healAllCharacters: "historyCmd.healAllCharacters",
  fillAllEnergy: "historyCmd.fillAllEnergy",
  prepareNewRound: "historyCmd.prepareNewRound",
  drawTopCard: "historyCmd.drawTopCard",
  rollRandomDice: "historyCmd.rollRandomDice",
} as const satisfies Record<EditorCommand["type"], I18nKey>;

export function formatSessionHistoryLabel(
  label: SessionHistoryLabel,
  t: Translator,
): string {
  switch (label.kind) {
    case "initial":
      return t("historyLabel.initial");
    case "batch":
      return t("historyLabel.batch", { count: label.count });
    case "fixAll":
      return t("historyLabel.fixAll");
    case "reset":
      return t("historyLabel.reset");
    case "importSnapshot":
      return t("historyLabel.importSnapshot");
    case "command": {
      const action = t(COMMAND_LABEL_KEYS[label.commandType]);
      if (typeof label.who === "number") {
        return t("historyLabel.withPlayer", { who: label.who, action });
      }
      return action;
    }
    default: {
      const unreachable: never = label;
      return String(unreachable);
    }
  }
}

export function formatSnapshotParseError(
  error: SnapshotParseError,
  t: Translator,
): string {
  switch (error.kind) {
    case "invalidJson":
      return t("snapshot.errInvalidJson", { message: error.message });
    case "emptySnapshot":
      return t("snapshot.errEmptySnapshot");
    case "deserializeFailed":
      return t("snapshot.errDeserialize", { message: error.message });
    default: {
      const unreachable: never = error;
      return String(unreachable);
    }
  }
}

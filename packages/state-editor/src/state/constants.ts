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
  type CharacterTag,
  type EntityTag,
  type EntityType,
  type InsufficientDiceBehavior,
} from "@gi-tcg/core";
import { Aura, DiceType } from "@gi-tcg/typings";
import type { I18nKey, Translator } from "../i18n";
import type { ConflictEquipmentCategory, EditablePhase } from "./types";

export const EDITABLE_PHASES: readonly EditablePhase[] = [
  "roll",
  "action",
  "end",
] as const;

const PHASE_KEYS: Record<EditablePhase, I18nKey> = {
  roll: "phase.roll",
  action: "phase.action",
  end: "phase.end",
};

const PHASE_SHORT_KEYS: Record<EditablePhase, I18nKey> = {
  roll: "phaseShort.roll",
  action: "phaseShort.action",
  end: "phaseShort.end",
};

export function getPhaseLabel(phase: EditablePhase, t: Translator): string {
  return t(PHASE_KEYS[phase]);
}

export function getPhaseShortLabel(
  phase: EditablePhase,
  t: Translator,
): string {
  return t(PHASE_SHORT_KEYS[phase]);
}

export function getPlungingStatusOptions(t: Translator): readonly {
  readonly value: PlungingStatus;
  readonly label: string;
}[] {
  return [
    { value: PlungingStatus.NONE, label: t("plunging.none") },
    { value: PlungingStatus.ELIGIBLE, label: t("plunging.eligible") },
    { value: PlungingStatus.CONSUMED, label: t("plunging.consumed") },
  ];
}

export function getInsufficientDiceOptions(t: Translator): readonly {
  readonly value: InsufficientDiceBehavior;
  readonly label: string;
}[] {
  return [
    { value: "throw", label: t("insufficientDice.throw") },
    { value: "skipConsume", label: t("insufficientDice.skipConsume") },
    { value: "skipAction", label: t("insufficientDice.skipAction") },
  ];
}

export const DICE_OPTIONS = [
  DiceType.Omni,
  DiceType.Cryo,
  DiceType.Hydro,
  DiceType.Pyro,
  DiceType.Electro,
  DiceType.Geo,
  DiceType.Dendro,
  DiceType.Anemo,
] as const;

export type EditableDiceType = (typeof DICE_OPTIONS)[number];

const DICE_KEYS: Record<EditableDiceType, I18nKey> = {
  [DiceType.Cryo]: "dice.cryo",
  [DiceType.Hydro]: "dice.hydro",
  [DiceType.Pyro]: "dice.pyro",
  [DiceType.Electro]: "dice.electro",
  [DiceType.Anemo]: "dice.anemo",
  [DiceType.Geo]: "dice.geo",
  [DiceType.Dendro]: "dice.dendro",
  [DiceType.Omni]: "dice.omni",
};

export function getDiceLabel(type: number, t: Translator): string {
  const key = DICE_KEYS[type as EditableDiceType];
  return key ? t(key) : t("dice.unknown");
}

export const DICE_COLOR_NAMES: Record<EditableDiceType, string> = {
  [DiceType.Cryo]: "Cryo",
  [DiceType.Hydro]: "Hydro",
  [DiceType.Pyro]: "Pyro",
  [DiceType.Electro]: "Electro",
  [DiceType.Anemo]: "Anemo",
  [DiceType.Geo]: "Geo",
  [DiceType.Dendro]: "Dendro",
  [DiceType.Omni]: "Omni",
};

export const AURA_OPTIONS = [
  Aura.None,
  Aura.Cryo,
  Aura.Hydro,
  Aura.Pyro,
  Aura.Electro,
  Aura.Dendro,
  Aura.CryoDendro,
] as const;

export type EditableAura = (typeof AURA_OPTIONS)[number];

const AURA_KEYS: Record<EditableAura, I18nKey> = {
  [Aura.None]: "aura.none",
  [Aura.Cryo]: "aura.cryo",
  [Aura.Hydro]: "aura.hydro",
  [Aura.Pyro]: "aura.pyro",
  [Aura.Electro]: "aura.electro",
  [Aura.Dendro]: "aura.dendro",
  [Aura.CryoDendro]: "aura.cryoDendro",
};

export function getAuraLabel(aura: EditableAura, t: Translator): string {
  return t(AURA_KEYS[aura]);
}

export const AURA_ICON_IDS: Record<EditableAura, readonly number[]> = {
  [Aura.None]: [],
  [Aura.Cryo]: [1],
  [Aura.Hydro]: [2],
  [Aura.Pyro]: [3],
  [Aura.Electro]: [4],
  [Aura.Dendro]: [7],
  [Aura.CryoDendro]: [1, 7],
};

const ENTITY_TYPE_KEYS: Record<EntityType, I18nKey> = {
  combatStatus: "entityType.combatStatus",
  status: "entityType.status",
  equipment: "entityType.equipment",
  support: "entityType.support",
  summon: "entityType.summon",
  eventCard: "entityType.eventCard",
};

export function getEntityTypeLabel(type: EntityType, t: Translator): string {
  return t(ENTITY_TYPE_KEYS[type]);
}

export const WEAPON_TAGS = [
  "sword",
  "claymore",
  "pole",
  "catalyst",
  "bow",
] as const;

const EQUIPMENT_CATEGORY_KEYS: Record<ConflictEquipmentCategory, I18nKey> = {
  weapon: "equipCategory.weapon",
  artifact: "equipCategory.artifact",
  technique: "equipCategory.technique",
};

export function getEquipmentCategoryLabel(
  category: ConflictEquipmentCategory,
  t: Translator,
): string {
  return t(EQUIPMENT_CATEGORY_KEYS[category]);
}

export const SPECIAL_ENERGY_KEYS: Record<string, I18nKey> = {
  fightingSpirit: "energy.fightingSpirit",
  serpentsSubtlety: "energy.serpentsSubtlety",
};

const TAG_KEYS: Record<EntityTag, I18nKey> = {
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
};

export function getTagLabel(tag: EntityTag, t: Translator): string {
  return t(TAG_KEYS[tag]);
}

export const CHARACTER_TAG_CATEGORIES = {
  element: ["cryo", "hydro", "pyro", "electro", "anemo", "geo", "dendro"],
  weapon: ["sword", "claymore", "pole", "catalyst", "bow", "otherWeapon"],
  nation: [
    "mondstadt",
    "liyue",
    "inazuma",
    "sumeru",
    "fontaine",
    "natlan",
    "nodkrai",
    "fatui",
    "eremite",
    "monster",
    "hilichurl",
    "sacread",
    "calamity",
  ],
} as const satisfies Record<string, readonly CharacterTag[]>;

const CHARACTER_TAG_KEYS: Record<CharacterTag, I18nKey> = {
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
};

export function getCharacterTagLabel(
  tag: CharacterTag,
  t: Translator,
): string {
  return t(CHARACTER_TAG_KEYS[tag]);
}

export const CARD_ENTITY_FILTER_TAGS: readonly EntityTag<
  "equipment" | "support" | "eventCard"
>[] = [
  "legend",
  "action",
  "food",
  "resonance",
  "hexenzirkel",
  "talent",
  "artifact",
  "technique",
  "weapon",
  "sword",
  "claymore",
  "pole",
  "catalyst",
  "bow",
  "ally",
  "place",
  "item",
  "blessing",
];

export const CHARACTER_ENTITY_FILTER_TAGS: readonly EntityTag<
  "status" | "equipment"
>[] = [
  "shield",
  "barrier",
  "preparingSkill",
  "nightsoulsBlessing",
  "talent",
  "artifact",
  "technique",
  "weapon",
  "sword",
  "claymore",
  "pole",
  "catalyst",
  "bow",
];

export const SUPPORT_FILTER_TAGS: readonly EntityTag<"support">[] = [
  "ally",
  "place",
  "item",
  "blessing",
  "adventureSpot",
];

export const SUMMON_FILTER_TAGS: readonly EntityTag<"summon">[] = ["barrier"];

export const COMBAT_STATUS_FILTER_TAGS: readonly EntityTag<"combatStatus">[] = [
  "shield",
  "barrier",
];

export const ALL_ENTITY_FILTER_TAGS: readonly EntityTag[] = [
  "legend",
  "action",
  "food",
  "resonance",
  "hexenzirkel",
  "shield",
  "barrier",
  "preparingSkill",
  "nightsoulsBlessing",
  "talent",
  "artifact",
  "technique",
  "weapon",
  "sword",
  "claymore",
  "pole",
  "catalyst",
  "bow",
  "ally",
  "place",
  "item",
  "blessing",
  "adventureSpot",
];

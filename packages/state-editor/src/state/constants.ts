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
  type CharacterState,
  type CharacterTag,
  type EntityTag,
  type InsufficientDiceBehavior,
  type PhaseType,
} from "@gi-tcg/core";
import { Aura, DiceType } from "@gi-tcg/typings";
import { diceIndex, toSortedBy } from "@gi-tcg/utils";
import type { I18nKey, Translator } from "../i18n";
import type {
  ConflictEquipmentCategory,
  EditablePhase,
  LoosePlayerState,
} from "./types";

export const EDITABLE_PHASES = [
  "initHands",
  "initActives",
  "roll",
  "action",
  "end",
] as const;

export const EDITABLE_PHASE_SET: ReadonlySet<string> = new Set(EDITABLE_PHASES);

export const PHASE_META = {
  initHands: { labelKey: "phase.initHands", shortKey: "phaseShort.initHands" },
  initActives: {
    labelKey: "phase.initActives",
    shortKey: "phaseShort.initActives",
  },
  roll: { labelKey: "phase.roll", shortKey: "phaseShort.roll" },
  action: { labelKey: "phase.action", shortKey: "phaseShort.action" },
  end: { labelKey: "phase.end", shortKey: "phaseShort.end" },
} as const satisfies Record<
  EditablePhase,
  { readonly labelKey: I18nKey; readonly shortKey: I18nKey }
>;

export function getPhaseLabel(phase: PhaseType, t: Translator): string {
  return EDITABLE_PHASE_SET.has(phase)
    ? t(PHASE_META[phase as EditablePhase].labelKey)
    : phase;
}

export function getPhaseShortLabel(phase: PhaseType, t: Translator): string {
  return EDITABLE_PHASE_SET.has(phase)
    ? t(PHASE_META[phase as EditablePhase].shortKey)
    : phase;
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

export const EDITABLE_DICE_SET: ReadonlySet<number> = new Set(DICE_OPTIONS);

export const DICE_META = {
  [DiceType.Omni]: { labelKey: "dice.omni", colorName: "Omni" },
  [DiceType.Cryo]: { labelKey: "dice.cryo", colorName: "Cryo" },
  [DiceType.Hydro]: { labelKey: "dice.hydro", colorName: "Hydro" },
  [DiceType.Pyro]: { labelKey: "dice.pyro", colorName: "Pyro" },
  [DiceType.Electro]: { labelKey: "dice.electro", colorName: "Electro" },
  [DiceType.Geo]: { labelKey: "dice.geo", colorName: "Geo" },
  [DiceType.Dendro]: { labelKey: "dice.dendro", colorName: "Dendro" },
  [DiceType.Anemo]: { labelKey: "dice.anemo", colorName: "Anemo" },
} as const satisfies Record<
  EditableDiceType,
  { readonly labelKey: I18nKey; readonly colorName: string }
>;

export function getDiceLabel(type: number, t: Translator): string {
  return EDITABLE_DICE_SET.has(type)
    ? t(DICE_META[type as EditableDiceType].labelKey)
    : t("dice.unknown");
}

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

export const EDITABLE_AURA_SET: ReadonlySet<number> = new Set(AURA_OPTIONS);

export const AURA_META = {
  [Aura.None]: { labelKey: "aura.none", iconIds: [] },
  [Aura.Cryo]: { labelKey: "aura.cryo", iconIds: [1] },
  [Aura.Hydro]: { labelKey: "aura.hydro", iconIds: [2] },
  [Aura.Pyro]: { labelKey: "aura.pyro", iconIds: [3] },
  [Aura.Electro]: { labelKey: "aura.electro", iconIds: [4] },
  [Aura.Dendro]: { labelKey: "aura.dendro", iconIds: [7] },
  [Aura.CryoDendro]: { labelKey: "aura.cryoDendro", iconIds: [1, 7] },
} as const satisfies Record<
  EditableAura,
  { readonly labelKey: I18nKey; readonly iconIds: readonly number[] }
>;

export function getAuraLabel(aura: number, t: Translator): string {
  return EDITABLE_AURA_SET.has(aura)
    ? t(AURA_META[aura as EditableAura].labelKey)
    : t("unknown");
}

export const WEAPON_TAGS = [
  "sword",
  "claymore",
  "pole",
  "catalyst",
  "bow",
] as const satisfies readonly EntityTag<"equipment">[];

export const EQUIPMENT_CATEGORY_KEYS = {
  weapon: "equipCategory.weapon",
  artifact: "equipCategory.artifact",
  technique: "equipCategory.technique",
} as const satisfies Record<ConflictEquipmentCategory, I18nKey>;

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
  arkhe: ["pneuma", "ousia"],
} as const satisfies Record<string, readonly CharacterTag[]>;

export const CARD_ENTITY_FILTER_TAGS: readonly EntityTag<
  "equipment" | "support" | "eventCard"
>[] = [
  "legend",
  "action",
  "food",
  "resonance",
  "abyss",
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
  "adventureSpot",
];

export const CHARACTER_ENTITY_FILTER_TAGS: readonly EntityTag<
  "status" | "equipment"
>[] = [
  "shield",
  "barrier",
  "normalAsPlunging",
  "bondOfLife",
  "disableSkill",
  "immuneControl",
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
  "normalAsPlunging",
  "eventEffectless",
];

export const ALL_ENTITY_FILTER_TAGS: readonly EntityTag[] = [
  "legend",
  "action",
  "food",
  "resonance",
  "abyss",
  "hexenzirkel",
  "shield",
  "barrier",
  "normalAsPlunging",
  "bondOfLife",
  "disableSkill",
  "immuneControl",
  "preparingSkill",
  "eventEffectless",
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

const CHARACTER_ELEMENT_TO_DICE: Readonly<
  Partial<Record<CharacterTag, EditableDiceType>>
> = {
  cryo: DiceType.Cryo,
  hydro: DiceType.Hydro,
  pyro: DiceType.Pyro,
  electro: DiceType.Electro,
  geo: DiceType.Geo,
  dendro: DiceType.Dendro,
  anemo: DiceType.Anemo,
};

/** Return the distinct elemental dice types corresponding to the player's characters. */
export function getPlayerTeamDiceTypes(
  player: LoosePlayerState,
): readonly EditableDiceType[] {
  const found = new Set(
    player.characters
      .filter((character): character is CharacterState => Boolean(character))
      .flatMap((character) =>
        character.definition.tags
          .map((tag) => CHARACTER_ELEMENT_TO_DICE[tag])
          .filter((dice): dice is EditableDiceType => Boolean(dice)),
      ),
  );
  return DICE_OPTIONS.filter((dice) => found.has(dice));
}

/** Build an even dice distribution matching the player's character elements (fallback Omni). */
export function buildTeamPresetDice(
  player: LoosePlayerState,
  maxDiceCount: number,
  count = 8,
): EditableDiceType[] {
  const targetCount = Math.min(
    Math.max(0, Math.trunc(count)),
    Math.max(0, maxDiceCount),
  );
  if (targetCount === 0) {
    return [];
  }
  const elements = getPlayerTeamDiceTypes(player);
  const pool: readonly EditableDiceType[] =
    elements.length > 0 ? elements : [DiceType.Omni];
  const raw = Array.from(
    { length: targetCount },
    (_, index) => pool[index % pool.length],
  );
  return toSortedBy(raw, (item) => diceIndex(item));
}

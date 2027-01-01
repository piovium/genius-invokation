// Copyright (C) 2024-2025 Guyutongxue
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

import { DamageType, DiceType, Reaction } from "@gi-tcg/typings";
import {
  Errored,
  Loading,
  createSignal,
  createContext,
  useContext,
  untrack,
  For,
  Match,
  Show,
  Switch,
  createMemo,
  createEffect,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import { useUiContext } from "../hooks/context";
import type {
  CardHistoryChildren,
  CharacterHistoryChildren,
  CreateEntityHistoryChild,
  EnergyHistoryChild,
  RemoveEntityHistoryChild,
  PocketHistoryBlock,
  VariableChangeHistoryChild,
  HistoryBlock,
  HistoryChildren,
  HistoryDetailBlock,
  HistoryHintBlock,
} from "../history/typings";
import { AssetFallback } from "./AssetFallback";
import { Image } from "./Image";
import type { EntityRawData } from "@gi-tcg/assets-manager";
import TuningIcon from "../svg/TuningIcon.svg?fb";
import DefeatedPreviewIcon from "../svg/DefeatedPreviewIcon.svg?fb";
import RevivePreviewIcon from "../svg/RevivePreviewIcon.svg?fb";
import SwitchActiveHistoryIcon from "../svg/SwitchActiveHistoryIcon.svg?fb";
import TriggerIcon from "../svg/TriggerIcon.svg?fb";
import CardFrameSummon from "../svg/CardFrameSummon.svg?fb";
import CardbackNormal from "../svg/CardbackNormal.svg?fb";
import CardFrameNormal from "../svg/CardFrameNormal.svg?fb";
import SelectOptionCard from "../svg/SelectOption.svg?fb";
import { SelectOptionImage, textWithReference } from "./SelectOptionView";
import { DAMAGE_COLOR } from "./Damage";
import { REACTION_TEXT_MAP } from "./Reaction";
import { InlineDice } from "./Dice";
import { MoreStatus } from "./StatusGroup";

export const WhoContext = createContext<() => 0 | 1>(() => 0 as 0 | 1);
export function useWho() {
  return useContext(WhoContext);
}

const useDefinitionName = () => {
  const { assetsManager } = useUiContext();
  return (definitionId?: number) =>
    definitionId ? assetsManager().getNameSync(definitionId) : "???";
};

function InlineImage(props: { type: "dice" | "element" | "icon"; id: number }) {
  return (
    <span class="inline-flex items-center justify-center align-middle">
      <Show
        when={props.type !== "dice"}
        fallback={<InlineDice class="h-3.5 w-3.5 my--0.5" type={props.id} />}
      >
        <Image
          class="h-3.5 w-3.5 my--0.5"
          imageId={props.id}
          type="icon"
          zeroIsPhysic={props.type === "element"}
          fallback={props.type === "element" ? "state" : "skill"}
        />
      </Show>
    </span>
  );
}

function HistoryVariableName(props: { child: VariableChangeHistoryChild }) {
  const { assetsManager } = useUiContext();
  const tokenName = createMemo(async () => {
    const data = await assetsManager().getData(props.child.cardDefinitionId);
    return "shownTokenName" in data ? data.shownTokenName : void 0;
  });
  return (
    <span title={props.child.variableName}>
      <AssetFallback
        on={[props.child.cardDefinitionId, assetsManager()]}
        fallback={props.child.variableName}
      >
        {tokenName() ?? props.child.variableName}
      </AssetFallback>
    </span>
  );
}

function isAttachedEntity(
  child: CreateEntityHistoryChild | RemoveEntityHistoryChild,
) {
  return (
    child.entityType === "status" ||
    child.entityType === "equipment" ||
    child.entityType === "attachment"
  );
}

function HistoryChildDescription(props: {
  child: HistoryChildren;
  opp: boolean;
}) {
  const { assetsManager, t } = useUiContext();
  const definitionName = useDefinitionName();

  const diceIconAndText = (type: DiceType) => {
    if (type === DiceType.Void) {
      return t("history.unknownDice");
    }
    return (
      <>
        <InlineImage type="dice" id={type} />
        {assetsManager().getNameSync(
          type === DiceType.Omni ? -411 : -300 - type,
        )}
      </>
    );
  };

  const entityIconAndText = (id: number) => (
    <>
      <InlineImage type="icon" id={id} />
      {definitionName(id)}
    </>
  );

  const elementIconAndText = (type: DamageType, nameId: number) => (
    <>
      {type <= 7 && <InlineImage type="element" id={type} />}
      <span
        style={{
          color:
            type >= 1 && type <= 7 ? `var(--c-${DAMAGE_COLOR[type]})` : void 0,
        }}
      >
        {assetsManager().getNameSync(nameId)}
      </span>
    </>
  );

  const reactionIconAndText = (reaction: Reaction, apply: DamageType) => {
    const { elements, nameKey } = REACTION_TEXT_MAP[reaction];
    const [first, second] = elements;
    return (
      <>
        (<InlineImage type="element" id={first === apply ? second : first} />
        <InlineImage type="element" id={apply} />
        {t(nameKey)})
      </>
    );
  };

  const description = () => {
    const child = props.child;
    switch (child.type) {
      case "switchActive": {
        return `${t("history.switchActive")}(${
          child.isOverloaded ? t("history.overloaded") : t("history.cardEffect")
        })`;
      }
      case "willTriggered": {
        return t("history.willTriggered");
      }
      case "drawCard": {
        return t(props.opp ? "history.oppDrawCards" : "history.myDrawCards", {
          count: child.drawCardsCount,
        });
      }
      case "stealHand": {
        return t(
          props.opp ? "history.oppStealMyHand" : "history.myStealOppHand",
        );
      }
      case "createEntity": {
        if (isAttachedEntity(child)) {
          return t.rich(
            child.entityType === "equipment"
              ? "history.createEquipment"
              : "history.createStatus",
            { entity: entityIconAndText(child.entityDefinitionId) },
          );
        } else {
          // child.entityType === "combatStatus" | "summon" | "support"
          const key =
            `history.${props.opp ? "opp" : "my"}Create${child.entityType === "combatStatus" ? "CombatStatus" : child.entityType === "summon" ? "Summon" : "Support"}` as const;
          return t(key);
        }
      }
      case "generateDice": {
        return t.rich(`history.${props.opp ? "opp" : "my"}GenerateDice`, {
          count: child.count,
          diceType: diceIconAndText(child.diceType),
        });
      }
      case "absorbDice": {
        return t(props.opp ? "history.oppAbsorbDice" : "history.myAbsorbDice", {
          count: child.count,
        });
      }
      case "createCard": {
        return t(
          child.target === "pile"
            ? props.opp
              ? "history.oppCreateCardToPile"
              : "history.myCreateCardToPile"
            : props.opp
              ? "history.oppGainHandCard"
              : "history.myGainHandCard",
        );
      }
      case "switchCard": {
        return t(
          props.opp ? "history.oppSwitchHandOnce" : "history.mySwitchHandOnce",
        );
      }
      case "undrawCard": {
        return t(
          props.opp ? "history.oppPutHandToPile" : "history.myPutHandToPile",
          { count: child.count },
        );
      }
      case "rerollDice": {
        return t(
          props.opp ? "history.oppRerolledTimes" : "history.myRerolledTimes",
          { count: child.count },
        );
      }
      case "damage": {
        const type = child.damageType;
        return [
          t.rich("history.takeDamage", {
            count: child.damageValue,
            damageType: elementIconAndText(
              type,
              type === DamageType.Piercing ? -5 : -100 - type,
            ),
          }),
          child.reaction ? reactionIconAndText(child.reaction, type) : "",
          t("history.healthTo", {
            old: child.oldHealth,
            next: child.newHealth,
          }),
          child.causeDefeated && t("history.defeated"),
        ];
      }
      case "heal": {
        const prefixTextKey =
          child.healType === "revive"
            ? "history.reviveAnd"
            : child.healType === "immuneDefeated"
              ? "history.immuneDefeatedAnd"
              : ("history.healed" as const);

        return (
          t(prefixTextKey, { count: child.healValue }) +
          t("history.healthTo", {
            old: child.oldHealth,
            next: child.newHealth,
          })
        );
      }
      case "apply": {
        const type = child.elementType;
        return [
          t.rich("history.applyElement", {
            elementType: elementIconAndText(type, -300 - type),
          }),
          child.reaction ? reactionIconAndText(child.reaction, type) : "",
        ];
      }
      case "increaseMaxHealth": {
        return t("history.gainMaxHealth", {
          count: child.newMaxHealth - child.oldMaxHealth,
          old: child.oldMaxHealth,
          next: child.newMaxHealth,
        });
      }
      case "energy": {
        const energyValue = child.newEnergy - child.oldEnergy;
        return t(
          energyValue > 0 ? "history.gainEnergy" : "history.loseEnergy",
          {
            count: Math.abs(energyValue),
            old: child.oldEnergy,
            next: child.newEnergy,
          },
        );
      }
      case "removeCard": {
        return t(
          props.opp ? "history.oppDiscardHand" : "history.myDiscardHand",
        );
      }
      case "variableChange": {
        return (
          <>
            <HistoryVariableName child={child} />
            {`: ${child.oldValue}→${child.newValue}`}
          </>
        );
      }
      case "cardVariableReset": {
        return t("history.cardVariableReset");
      }
      case "removeEntity": {
        if (isAttachedEntity(child)) {
          return t.rich(
            child.entityType === "equipment"
              ? "history.removeEquipment"
              : "history.removeStatus",
            { entity: entityIconAndText(child.entityDefinitionId) },
          );
        } else {
          // child.entityType === "combatStatus" | "summon" | "support"
          return t(
            child.entityType === "combatStatus"
              ? "history.removeCombatStatus"
              : child.entityType === "summon"
                ? "history.removeSummon"
                : "history.removeSupport",
          );
        }
      }
      case "convertDice": {
        // 对方转换元素骰的数目由不完整的数据计算得到，为避免误导始终显示 SomeDice
        const uncertain = props.opp && !child.isTuning;
        const key =
          `history.${props.opp ? "opp" : "my"}Convert${uncertain ? "Some" : "To"}Dice` as const;
        return t.rich(key, {
          diceType: diceIconAndText(child.diceType),
          count: child.count,
        });
      }
      case "playCardNoEffect": {
        return t("history.blockedNoEffect");
      }
      case "transformDefinition": {
        return t(
          child.stage === "old"
            ? "history.transformOld"
            : "history.transformNew",
        );
      }
      case "swapCharacterPosition": {
        return t("history.swapPosition", {
          name: definitionName(child.character1DefinitionId) ?? "???",
        });
      }
      case "overflowCard": {
        return t("history.overflowCard");
      }
    }
  };

  return <p class="text-2.5 text-#b2afa8">{description()}</p>;
}

function HistoryHint(props: { block: HistoryHintBlock }) {
  const who = useWho();
  const { t } = useUiContext();
  const isOpp = () =>
    props.block.type === "action" && props.block.who !== who();
  const text = () => {
    const block = props.block;
    if (block.type === "action") {
      return block.actionType === "action"
        ? t(isOpp() ? "history.oppActionTurn" : "history.myActionTurn")
        : t(isOpp() ? "history.oppDeclareEndTurn" : "history.myDeclareEndTurn");
    }
    switch (block.newPhase) {
      case "initHands":
        return t("history.replaceInitialHand");
      case "initActives":
        return t("history.chooseInitialActiveCharacter");
      case "action":
        return t("history.roundStart", { round: block.roundNumber });
      case "end":
        return t("history.endPhase");
    }
  };
  return (
    <div
      class={[
        "w-full h-6 rounded-sm shrink-0 text-center text-3 font-bold line-height-loose",
        props.block.type === "changePhase"
          ? "bg-#212933 text-#b1ada8"
          : "bg-#885e2e data-[opp]:bg-#3e69a8 text-#efb264 data-[opp]:text-#9bc6ff",
      ]}
      data-opp={isOpp()}
    >
      {text()}
    </div>
  );
}

interface HistoryChildrenSummary {
  characterSummary: CharacterSummary[];
  cardSummary: CardSummary[];
}
interface CharacterSummary {
  characterDefinitionId: number;
  who: 0 | 1;
  damage: boolean;
  damageSum: number;
  defeated: boolean;
  heal: boolean;
  healSum: number;
  revive: boolean;
  switchActive: boolean;
  elemental: DamageType[][];
  status: number[];
  combatStatus: number[];
  children: CharacterHistoryChildren[];
}
interface CardSummary {
  cardDefinitionId: number;
  who: 0 | 1;
  type: (
    | "removeCard"
    | "createCard"
    | "overflowCard"
    | "removeEntity"
    | "createEntity"
    | "createAttachment"
  )[];
  children: CardHistoryChildren[];
  attachment: number[];
}

function getOrCreateCharacterSummary(
  charMap: Map<string, CharacterSummary>,
  c: {
    characterDefinitionId: number;
    who: 0 | 1;
  },
): CharacterSummary {
  const charId = c.characterDefinitionId;
  const who = c.who;
  const key = `${charId}:${who}`;
  if (!charMap.has(key)) {
    charMap.set(key, {
      characterDefinitionId: charId,
      who: who,
      damage: false,
      damageSum: 0,
      defeated: false,
      heal: false,
      healSum: 0,
      revive: false,
      switchActive: false,
      elemental: [],
      status: [],
      combatStatus: [],
      children: [],
    });
  }
  return charMap.get(key)!;
}

function getOrCreateCardSummary(
  cardMap: Map<string, CardSummary>,
  c: {
    cardDefinitionId: number;
    who: 0 | 1;
  },
): CardSummary {
  const charId = c.cardDefinitionId;
  const who = c.who;
  const key = `${charId}:${who}`;
  if (!cardMap.has(key)) {
    cardMap.set(key, {
      cardDefinitionId: charId,
      who: who,
      type: [],
      children: [],
      attachment: [],
    });
  }
  return cardMap.get(key)!;
}

function buildSummary(children: HistoryChildren[]): HistoryChildrenSummary {
  const charMap = new Map<string, CharacterSummary>();
  const cardMap = new Map<string, CardSummary>();

  let summary: CharacterSummary | CardSummary | undefined;

  for (const c of children) {
    if (c.type === "damage") {
      summary = getOrCreateCharacterSummary(charMap, c);
      summary.children.push(c);
      summary.damage = true;
      summary.damageSum += c.damageValue;
      if (c.causeDefeated) {
        summary.defeated = true;
      }
      if (c.reaction) {
        summary.elemental.push(
          REACTION_TEXT_MAP[c.reaction].elements as DamageType[],
        );
      } else if (c.damageType >= 1 && c.damageType <= 7) {
        summary.elemental.push([c.damageType]);
      }
    } else if (c.type === "heal") {
      summary = getOrCreateCharacterSummary(charMap, c);
      summary.children.push(c);
      summary.heal = true;
      summary.healSum += c.healValue;
      if (c.healType === "revive" || c.healType === "immuneDefeated") {
        summary.revive = true;
      }
    } else if (c.type === "switchActive") {
      summary = getOrCreateCharacterSummary(charMap, c);
      summary.children.push(c);
      summary.switchActive = true;
    } else if (c.type === "apply") {
      summary = getOrCreateCharacterSummary(charMap, c);
      summary.children.push(c);
      if (c.reaction) {
        summary.elemental.push(
          REACTION_TEXT_MAP[c.reaction].elements as DamageType[],
        );
      } else {
        summary.elemental.push([c.elementType]);
      }
    } else if (c.type === "createEntity") {
      if (c.entityType === "status") {
        summary = getOrCreateCharacterSummary(charMap, {
          characterDefinitionId: c.masterDefinitionId!,
          who: c.who,
        });
        summary.children.push(
          c as Extract<CreateEntityHistoryChild, { entityType: "state" }>,
        );
        summary.status.push(c.entityDefinitionId);
      } else if (c.entityType === "combatStatus") {
        summary = getOrCreateCharacterSummary(charMap, {
          characterDefinitionId: c.masterDefinitionId!,
          who: c.who,
        });
        summary.children.push(
          c as Extract<
            CreateEntityHistoryChild,
            { entityType: "combatStatus" }
          >,
        );
        summary.combatStatus.push(c.entityDefinitionId);
      } else if (c.entityType === "summon") {
        summary = getOrCreateCardSummary(cardMap, {
          cardDefinitionId: c.entityDefinitionId,
          who: c.who,
        });
        summary.children.push(
          c as Extract<CreateEntityHistoryChild, { entityType: "summon" }>,
        );
        summary.type.push(c.type);
      } else if (c.entityType === "support") {
        summary = getOrCreateCardSummary(cardMap, {
          cardDefinitionId: c.entityDefinitionId,
          who: c.who,
        });
        summary.children.push(
          c as Extract<CreateEntityHistoryChild, { entityType: "support" }>,
        );
        summary.type.push(c.type);
      } else if (c.entityType === "attachment") {
        summary = getOrCreateCardSummary(cardMap, {
          cardDefinitionId: c.masterDefinitionId!,
          who: c.who,
        });
        summary.children.push(
          c as Extract<CreateEntityHistoryChild, { entityType: "attachment" }>,
        );
        summary.type.push("createAttachment");
        summary.attachment.push(c.entityDefinitionId);
      }
    } else if (c.type === "createCard" && c.target === "hands") {
      summary = getOrCreateCardSummary(cardMap, c);
      summary.children.push(c);
      summary.type.push(c.type);
    } else if (c.type === "overflowCard") {
      summary = getOrCreateCardSummary(cardMap, c);
      summary.type.push(c.type);
    } else if (c.type === "removeCard") {
      summary = getOrCreateCardSummary(cardMap, c);
      summary.children.push(c);
      summary.type.push(c.type);
    } else if (c.type === "removeEntity") {
      if (c.entityType === "summon") {
        summary = getOrCreateCardSummary(cardMap, {
          cardDefinitionId: c.entityDefinitionId,
          who: c.who,
        });
        summary.children.push(
          c as Extract<CreateEntityHistoryChild, { entityType: "summon" }>,
        );
        summary.type.push(c.type);
      } else if (c.entityType === "support") {
        summary = getOrCreateCardSummary(cardMap, {
          cardDefinitionId: c.entityDefinitionId,
          who: c.who,
        });
        summary.children.push(
          c as Extract<CreateEntityHistoryChild, { entityType: "support" }>,
        );
        summary.type.push(c.type);
      }
    }
  }
  return {
    characterSummary: Array.from(charMap.values()),
    cardSummary: Array.from(cardMap.values()),
  };
}

interface SummaryShot {
  size: "normal" | "summon";
  who: 0 | 1 | "both";
  cardFace: number[];
  aura?: DamageType[] | "more";
  inner?: "damage" | "heal" | "switch" | "defeated";
  innerValue?: number | "more";
  innerValueSpecial?: boolean;
  status?: number[] | "more";
  combat?: number[] | "more";
}

function buildSummaryShots(children: HistoryChildren[]): SummaryShot[] {
  const { characterSummary, cardSummary } = buildSummary(children);
  const shotGroups = {
    damage: [] as CharacterSummary[],
    heal: [] as CharacterSummary[],
    apply: [] as CharacterSummary[],
    switch: [] as CharacterSummary[],
    status: [] as CharacterSummary[],
    discard: [] as CardSummary[],
    getcard: [] as CardSummary[],
    create: [] as CardSummary[],
    remove: [] as CardSummary[],
    attachment: [] as CardSummary[],
  } as const;
  const INNER_MAP: Partial<Record<ShotType, SummaryShot["inner"]>> = {
    damage: "damage",
    heal: "heal",
    switch: "switch",
    remove: "defeated",
    discard: "defeated",
  };

  type ShotGroup = typeof shotGroups;
  type ShotType = keyof ShotGroup;
  type ShotGroupEntry = {
    [K in ShotType]: ShotGroup[K] & { KEY: K };
  }[ShotType];
  type CardSummaryEntry = Extract<ShotGroupEntry, CardSummary[]>;
  type CharacterSummaryEntry = Extract<ShotGroupEntry, CharacterSummary[]>;

  const allSummaries = (): ShotGroupEntry[] => {
    return Object.entries(shotGroups).map(([key, value]) => {
      Object.defineProperty(value, "KEY", {
        value: key,
        configurable: true,
        enumerable: true,
      });
      return value as ShotGroupEntry;
    });
  };
  const isCharacterSummary = (
    e: ShotGroupEntry,
  ): e is CharacterSummaryEntry => {
    return ["damage", "heal", "apply", "switch", "status"].includes(e.KEY);
  };
  const isCardSummary = (e: ShotGroupEntry): e is CardSummaryEntry => {
    return ["discard", "getcard", "create", "remove", "attachment"].includes(
      e.KEY,
    );
  };

  for (const c of characterSummary) {
    if (c.damage || c.heal || !!c.elemental.length || c.switchActive) {
      if (c.damage) {
        shotGroups.damage.push(c);
      }
      if (c.heal && !c.damage) {
        shotGroups.heal.push(c);
      }
      if (c.heal && c.damage) {
        shotGroups.heal.push({
          ...c,
          damage: false,
          damageSum: 0,
          defeated: false,
          switchActive: false,
          elemental: [],
          status: [],
          combatStatus: [],
        });
      }
      if (!!c.elemental.length && !c.damage && !c.heal) {
        shotGroups.apply.push(c);
      }
      if (!!c.elemental.length && !c.damage && c.heal) {
        shotGroups.apply.push({
          ...c,
          damage: false,
          damageSum: 0,
          defeated: false,
          heal: false,
          healSum: 0,
          revive: false,
          switchActive: false,
          status: [],
          combatStatus: [],
        });
      }
      if (c.switchActive && !c.damage && !c.heal && !c.elemental.length) {
        shotGroups.switch.push(c);
      }
      if (c.switchActive && (c.damage || c.heal || !!c.elemental.length)) {
        shotGroups.switch.push({
          ...c,
          damage: false,
          damageSum: 0,
          defeated: false,
          heal: false,
          healSum: 0,
          revive: false,
          elemental: [],
          status: [],
          combatStatus: [],
        });
      }
    } else if (c.status.length > 0) {
      shotGroups.status.push(c);
    } else if (c.combatStatus.length > 0) {
      shotGroups.status.push(c);
    }
  }
  for (const c of cardSummary) {
    if (c.type.includes("createAttachment")) {
      shotGroups.attachment.push(c);
    }
    if (!(c.type.includes("createCard") && c.type.includes("removeCard"))) {
      if (c.type.includes("createCard") && !c.type.includes("overflowCard")) {
        shotGroups.getcard.push({ ...c, attachment: [] });
      }
      if (c.type.includes("removeCard")) {
        shotGroups.discard.push({ ...c, attachment: [] });
      }
    }
    if (!(c.type.includes("createEntity") && c.type.includes("removeEntity"))) {
      if (c.type.includes("createEntity")) {
        shotGroups.create.push({ ...c, attachment: [] });
      }
      if (c.type.includes("removeEntity")) {
        shotGroups.remove.push({ ...c, attachment: [] });
      }
    }
  }

  const makeAura = (l: CharacterSummary[]) => {
    const all = l.flatMap((ch) => ch.elemental);
    if (!all.length) {
      return;
    }
    return l.length === 1 && all.length === 1 ? all[0] : "more";
  };
  const makeStatus = (l: CharacterSummary[]) => {
    const all = l.flatMap((ch) => ch.status);
    if (!all.length) {
      return;
    }
    return l.length === 1 ? all : "more";
  };
  const makeCombat = (l: CharacterSummary[]) => {
    const all = l.flatMap((ch) => ch.combatStatus);
    if (!all.length) {
      return;
    }
    return l.length === 1 ? all : "more";
  };
  const makeValue = <T, K extends keyof T, const More>(
    list: T[],
    prop: K,
    more: More,
  ): T[K] | More => {
    if (list.length === 1) {
      return list[0][prop];
    }
    return more;
  };
  const makeAttachment = (l: CardSummary[]) => {
    const all = l.flatMap((c) => c.attachment);
    if (!all.length) {
      return;
    }
    return l.length === 1
      ? l[0].cardDefinitionId || all.length === 1
        ? all
        : "more"
      : "more";
  };

  const summaryShot: SummaryShot[] = [];
  for (const list of allSummaries()) {
    const type = list.KEY;
    if (!list.length) {
      continue;
    }

    const uniqueWhos = new Set(list.map((c) => c.who));
    const shot: SummaryShot = {
      size: ["remove", "create"].includes(type) ? "summon" : "normal",
      who: uniqueWhos.size === 1 ? [...uniqueWhos][0] : "both",
      cardFace: isCardSummary(list)
        ? list.map((c) => c.cardDefinitionId)
        : list.map((c) => c.characterDefinitionId),
      aura: isCharacterSummary(list) ? makeAura(list) : void 0,
      inner: INNER_MAP[type],
      innerValue:
        type === "damage"
          ? makeValue(list, "damageSum", "more")
          : type === "heal"
            ? makeValue(list, "healSum", "more")
            : void 0,
      innerValueSpecial:
        type === "damage"
          ? makeValue(list, "defeated", void 0)
          : type === "heal"
            ? makeValue(list, "revive", void 0)
            : void 0,
      status: isCharacterSummary(list)
        ? makeStatus(list)
        : makeAttachment(list),
      combat: isCharacterSummary(list) ? makeCombat(list) : void 0,
    };
    summaryShot.push(shot);
  }
  return summaryShot;
}

const CardDescriptionPart = (props: { cardDefinitionId: number }) => {
  const { assetsManager, t } = useUiContext();
  const data = createMemo(
    () =>
      assetsManager().getData(props.cardDefinitionId) as Promise<EntityRawData>,
  );
  return (
    <Show when={props.cardDefinitionId !== 0} fallback={<p>???</p>}>
      <Errored fallback={<p>{t("history.loadFailed")}</p>}>
        <Loading
          on={props.cardDefinitionId}
          fallback={<p>{t("history.loading")}</p>}
        >
          <p class="whitespace-pre-wrap">{data().description}</p>
        </Loading>
      </Errored>
    </Show>
  );
};

const SkillTriggeredPart = (props: {
  subtitle: string;
  imageId: number;
  name?: string;
}) => {
  return (
    <>
      <div class="text-3 text-#d4bc8e font-bold mb-1">{props.subtitle}</div>
      <div class="flex flex-row items-center gap-1">
        <Image
          imageId={props.imageId}
          type="icon"
          class="h-7 w-7"
          fallback="skill"
        />
        <span class="text-#fff3e0 text-3">{props.name}</span>
      </div>
    </>
  );
};

type HistoryEventBlock = Exclude<HistoryDetailBlock, PocketHistoryBlock>;

function getBlockEnergyChange(block: HistoryEventBlock) {
  function extractBlockEnergyProps(
    characterDefinitionId: number,
    maxEnergy: number,
  ) {
    const energyChildren = block.children.filter(
      (child): child is EnergyHistoryChild =>
        child.type === "energy" &&
        child.characterDefinitionId === characterDefinitionId,
    );
    if (energyChildren.length === 0) {
      return;
    }
    const { oldEnergy } = energyChildren[0];
    const { newEnergy } = energyChildren[energyChildren.length - 1];
    const energyValue = newEnergy - oldEnergy;
    return {
      oldEnergy,
      newEnergy,
      energyValue,
      how: energyValue >= 0 ? "gain" : "loss",
      maxEnergy,
    } as const;
  }

  switch (block.type) {
    case "switchOrChooseActive":
      return extractBlockEnergyProps(block.characterDefinitionId, 0); // 可填写maxEnergy
    case "useSkill":
      return block.skillType === "technique"
        ? void 0
        : extractBlockEnergyProps(block.callerDefinitionId, 0); // 可填写maxEnergy
    case "triggered":
      return extractBlockEnergyProps(block.masterOrCallerDefinitionId, 0); // 可填写maxEnergy
  }
}

function getCallerId(block: HistoryDetailBlock) {
  switch (block.type) {
    case "switchOrChooseActive":
      return block.characterDefinitionId;
    case "useSkill":
      return block.callerDefinitionId;
    case "triggered":
      return block.callerOrSkillDefinitionId;
    case "playCard":
    case "selectCard":
    case "elementalTuning":
      return block.cardDefinitionId;
  }
}

export interface HistoryCardProps {
  definitionId?: number;
  class?: JSX.ClassValue;
}

export function HistoryCard(props: HistoryCardProps) {
  return (
    <Show
      when={!!props.definitionId}
      fallback={<CardbackNormal class={props.class} />}
    >
      <>
        <Image
          class={["text-0", props.class]}
          imageId={props.definitionId as number}
          fallback="card"
        />
        <CardFrameNormal class={["pointer-events-none", props.class]} />
      </>
    </Show>
  );
}

export function HistorySummon(props: HistoryCardProps) {
  return (
    <Show
      when={!!props.definitionId}
      fallback={<div class={["bg-gray-700 b-2 b-white/50", props.class]} />}
    >
      <>
        <Image
          class={["text-0 rounded-sm", props.class]}
          imageId={props.definitionId as number}
          fallback="card"
        />
        <CardFrameSummon class={["pointer-events-none", props.class]} />
      </>
    </Show>
  );
}

function HistoryOption(props: { image?: string; class?: string }) {
  return (
    <div
      class={["pointer-events-none grid children:grid-area-[1/1]", props.class]}
    >
      <SelectOptionCard class="w-full h-full" />
      <SelectOptionImage
        image={props.image}
        class="h-25% aspect-square mt-18% justify-self-center rounded-full"
      />
    </div>
  );
}

function HistoryChild(props: { child: HistoryChildren; callerId?: number }) {
  const who = useWho();
  const { t } = useUiContext();
  const definitionName = useDefinitionName();
  const isOpp = () => props.child.who !== who();

  const image = createMemo<{ id?: number | "tuning"; cardFace?: boolean }>(
    () => {
      const child = props.child;
      switch (child.type) {
        case "switchActive":
        case "damage":
        case "heal":
        case "apply":
        case "increaseMaxHealth":
        case "energy":
          return { id: child.characterDefinitionId, cardFace: true };
        case "stealHand":
        case "createCard":
        case "removeCard":
        case "playCardNoEffect":
        case "overflowCard":
          return { id: child.cardDefinitionId, cardFace: true };
        case "variableChange":
        case "cardVariableReset":
        case "transformDefinition":
          return { id: child.cardDefinitionId };
        case "willTriggered":
          return { id: child.callerDefinitionId };
        case "swapCharacterPosition":
          return { id: child.character0DefinitionId };
        case "createEntity":
        case "removeEntity":
          return isAttachedEntity(child)
            ? { id: child.masterDefinitionId, cardFace: true }
            : { id: child.entityDefinitionId };
        case "convertDice":
          return child.isTuning
            ? { id: "tuning" as const }
            : { id: props.callerId };
        default:
          return { id: props.callerId };
      }
    },
  );

  const title = () => {
    const { id } = image();
    return id === "tuning" ? t("history.elementalTuning") : definitionName(id);
  };

  const healthChange = createMemo<
    { type: "damage" | "heal"; value: number; special: boolean } | undefined
  >(() => {
    const child = props.child;
    if (child.type === "damage") {
      return {
        type: child.type,
        value: child.damageValue,
        special: child.causeDefeated,
      };
    }
    if (child.type === "heal") {
      return {
        type: child.type,
        value: child.healValue,
        special: child.healType !== "normal",
      };
    }
  });

  return (
    <div
      class="w-full min-h-11.6 flex flex-row items-center shrink-0 bg-white/4 gap-2 p-1 b-l-4 b-#806440 data-[opp]:b-#48678b"
      data-opp={isOpp()}
    >
      <Switch>
        <Match when={!image().id}>
          <CardbackNormal class="w-5.6 h-9.6 shrink-0" />
        </Match>
        <Match when={image().id === "tuning"}>
          <div class="w-5.6 h-5.6 shrink-0">
            <TuningIcon />
          </div>
        </Match>
        <Match when={true}>
          <Image
            imageId={image().id as number}
            type={image().cardFace ? "cardFace" : void 0}
            class="w-5.6 shrink-0 min-h-5.6 max-h-9.6"
            fallback="skill"
          />
        </Match>
      </Switch>
      <div class="flex-1">
        <div class="flex gap-2 h-4 text-3 text-white mb-1">
          <span>{title()}</span>
          <Show when={healthChange()}>
            {(change) => (
              <div
                class="flex h-4 px-3 gap-1 rounded-full b-1 b-black bg-#d14f51 data-[increase]:bg-#6e9b3a"
                data-increase={change().type === "heal"}
              >
                <Show when={change().special}>
                  <Switch>
                    <Match when={change().type === "heal"}>
                      <RevivePreviewIcon class="h-5 w-5 mx--1 mt--1.5 shrink-0" />
                    </Match>
                    <Match when={change().type === "damage"}>
                      <DefeatedPreviewIcon class="h-5 w-5 mx--1 mt--1.5 shrink-0" />
                    </Match>
                  </Switch>
                </Show>
                <span class="line-height-3.5 font-bold">
                  {`${change().type === "heal" ? "+" : "-"}${change().value}`}
                </span>
              </div>
            )}
          </Show>
        </div>
        <HistoryChildDescription child={props.child} opp={isOpp()} />
      </div>
    </div>
  );
}

function HistorySummaryShot(props: { data: SummaryShot }) {
  return (
    <div
      class="w-24 grid grid-cols-1 grid-rows-[1fr_6fr_1fr] isolate"
      style={{ width: `${2.375 + props.data.cardFace.length * 0.25}rem` }}
    >
      <div class="grid-area-[1/1] w-10.5 flex justify-center">
        <Switch>
          <Match when={props.data.aura === "more"}>
            <MoreStatus class="w-3 h-3" />
          </Match>
          <Match when={!!props.data.aura}>
            <For each={props.data.aura as DamageType[]}>
              {(damageType) => (
                <Image imageId={damageType} class="h-3 w-3" fallback="state" />
              )}
            </For>
          </Match>
        </Switch>
      </div>
      <For each={props.data.cardFace.toReversed()}>
        {(imageId, index) => (
          <div
            class={[
              "grid-area-[2/1] justify-self-end grid children:grid-area-[1/1]",
              { "self-center": props.data.size === "summon" },
            ]}
            style={{ "margin-right": `${index() * 0.25}rem` }}
          >
            <Show
              when={props.data.size === "normal"}
              fallback={
                <HistorySummon definitionId={imageId} class="w-10.5 h-12.5" />
              }
            >
              <HistoryCard definitionId={imageId} class="w-10.5 h-18" />
            </Show>
          </div>
        )}
      </For>
      <Switch>
        <Match when={props.data.inner === "switch"}>
          <SwitchActiveHistoryIcon class="grid-area-[2/1] self-center h-9 w-9 mx-0.75" />
        </Match>
        <Match when={props.data.inner === "defeated"}>
          <DefeatedPreviewIcon class="grid-area-[2/1] self-center h-8 w-8 mx-1.25" />
        </Match>
      </Switch>
      <Switch>
        <Match when={props.data.inner === "damage"}>
          <div class="grid-area-[2/1] self-center h-4 w-12 z-1 mx--0.75 flex flex-row gap-1 justify-center text-white text-3 rounded-full b-1 b-black bg-#d14f51">
            <Show when={props.data.innerValueSpecial}>
              <DefeatedPreviewIcon class="h-5 w-5 mx--1 mt--1.5 shrink-0" />
            </Show>
            <span class="line-height-3.5 font-bold">
              {props.data.innerValue === "more"
                ? "···"
                : `-${props.data.innerValue}`}
            </span>
          </div>
        </Match>
        <Match when={props.data.inner === "heal"}>
          <div class="grid-area-[2/1] self-center h-4 w-12 z-1 mx--0.75 flex flex-row gap-1 justify-center text-white text-3 rounded-full b-1 b-black bg-#6e9b3a">
            <Show when={props.data.innerValueSpecial}>
              <RevivePreviewIcon class="h-5 w-5 mx--1 mt--1.5 shrink-0" />
            </Show>
            <span class="line-height-3.5 font-bold">
              {props.data.innerValue === "more"
                ? "···"
                : `+${props.data.innerValue}`}
            </span>
          </div>
        </Match>
      </Switch>
      <div class="grid-area-[2/1] self-end m-0.5 flex">
        <Switch>
          <Match when={props.data.status === "more"}>
            <MoreStatus class="w-3 h-3" />
          </Match>
          <Match when={!!props.data.status}>
            <For each={props.data.status as number[]}>
              {(status) => (
                <Image imageId={status} type="icon" class="h-3 w-3" />
              )}
            </For>
          </Match>
        </Switch>
      </div>
      <div class="grid-area-[3/1] flex">
        <Switch>
          <Match when={props.data.combat === "more"}>
            <MoreStatus class="w-3 h-3" />
          </Match>
          <Match when={!!props.data.combat}>
            <For each={props.data.combat as number[]}>
              {(combat) => (
                <Image imageId={combat} type="icon" class="h-3 w-3" />
              )}
            </For>
          </Match>
        </Switch>
      </div>
    </div>
  );
}


function HistoryBlockBox(props: {
  block: HistoryEventBlock;
  isSelected: boolean;
  onClick: () => void;
}) {
  const who = useWho();
  const { t } = useUiContext();
  const isOpp = () => props.block.who !== who();
  const summary = createMemo(() => ({
    shots: buildSummaryShots(props.block.children),
    // TODO @CherryC9H13N
    energyChange: void 0 // getBlockEnergyChange(props.block),
  }));
  const title = () => {
    const block = props.block;
    const side = isOpp() ? "opp" : "my";
    switch (block.type) {
      case "switchOrChooseActive":
        return t(
          `history.${side}${block.how === "init" ? "Initial" : block.how === "switch" ? "Switch" : "Choose"}ActiveTitle`,
        );
      case "useSkill":
        return t(
          `history.${side}Use${block.skillType === "technique" ? "Technique" : "Skill"}Title`,
        );
      case "triggered":
        return t("history.triggered");
      case "playCard":
        return t(`history.${side}PlayCardTitle`);
      case "selectCard":
        return t(`history.${side}SelectCardTitle`);
      case "selectOption":
        return t(`history.${side}SelectOptionTitle`);
      case "elementalTuning":
        return t(`history.${side}ElementalTuningTitle`);
    }
  };
  const image = createMemo(() => {
    const block = props.block;
    if (block.type === "selectOption") {
      return { size: "option", optionImage: block.selectedImage };
    }
    if (block.type === "triggered") {
      const {
        entityType,
        callerOrSkillDefinitionId,
        masterOrCallerDefinitionId,
      } = block;
      return {
        id:
          entityType === "equipment"
            ? callerOrSkillDefinitionId
            : masterOrCallerDefinitionId,
        size:
          entityType === "summon" || entityType === "support"
            ? "summon"
            : "normal",
        status:
          entityType === "status" || entityType === "attachment"
            ? callerOrSkillDefinitionId
            : void 0,
        combatStatus:
          entityType === "combatStatus" ? callerOrSkillDefinitionId : void 0,
      };
    }
    return { size: "normal", id: getCallerId(block) };
  });
  return (
    <div
      class={`w-full h-31 flex flex-col rounded-sm shrink-0 bg-[var(--bg-color)] border-[var(--bd-color)] b-2 relative overflow-clip history-block`}
      data-opp={isOpp()}
      data-selected={props.isSelected}
      onClick={() => props.onClick()}
    >
      <div class="w-full h-6 bg-[var(--title-color)] flex flex-row items-center px-1 gap-1">
        <div
          class="text-[var(--text-color)] text-3 font-bold whitespace-nowrap flex-1"
          data-opp={isOpp()}
        >
          {title()}
        </div>
        <For each={Array.from({ length: props.block.indent + 1 }, (_, i) => i)}>
          {() => <div class="w-1 h-full bg-[var(--bd-color)]" />}
        </For>
      </div>
      <div class="h-24 flex flex-row items-center justify-center gap-1.5">
        <div class="w-10.5 h-24 grid grid-cols-1 grid-rows-[1fr_6fr_1fr]">
          <Switch>
            <Match when={image().size === "option"}>
              <HistoryOption
                image={image().optionImage}
                class="grid-area-[2/1] w-10.5 h-18"
              />
            </Match>
            <Match when={image().size === "normal"}>
              <HistoryCard
                definitionId={image().id}
                class="grid-area-[2/1] w-10.5 h-18"
              />
            </Match>
            <Match when={image().size === "summon"}>
              <HistorySummon
                definitionId={image().id}
                class="grid-area-[2/1] place-self-center w-10.5 h-12.5"
              />
            </Match>
          </Switch>
          <Switch>
            <Match when={props.block.type === "switchOrChooseActive"}>
              <SwitchActiveHistoryIcon class="grid-area-[2/1] place-self-center h-9 w-9" />
            </Match>
            <Match when={props.block.type === "triggered"}>
              <TriggerIcon class="grid-area-[2/1] place-self-center h-9 w-9" />
            </Match>
            <Match when={props.block.type === "elementalTuning"}>
              <TuningIcon class="grid-area-[2/1] place-self-center h-8 w-8" />
            </Match>
          </Switch>
          <div class="grid-area-[2/1] self-end m-0.5 flex">
            <Show when={!!image().status}>
              <Image
                imageId={image().status as number}
                type="icon"
                class="h-3 w-3"
              />
            </Show>
          </div>
          <div class="grid-area-[3/1] flex">
            <Show when={!!image().combatStatus}>
              <Image
                imageId={image().combatStatus as number}
                type="icon"
                class="h-3 w-3"
              />
            </Show>
          </div>
        </div>
        <Show when={summary().shots.length}>
          <div class="w-4 font-bold text-white/80">→</div>
          <For each={summary().shots.slice(0, 3)}>
            {(shot) => <HistorySummaryShot data={shot} />}
          </For>
          <Show when={summary().shots.length > 3}>
            <div class="w-4 font-bold text-3 text-white/80">···</div>
          </Show>
        </Show>
      </div>
    </div>
  );
}

export interface HistoryPanelProps {
  who: 0 | 1;
  history: HistoryBlock[];
  onBackdropClick: () => void;
}

export function HistoryPanel(props: HistoryPanelProps) {
  const { t } = useUiContext();
  const [selectedBlock, setSelectedBlock] = createSignal<HistoryBlock | null>(
    null,
  );
  const [showBackToBottom, setShowBackToBottom] = createSignal(false);
  let scrollRef!: HTMLDivElement;

  const scrollToBottom = (behavior?: ScrollBehavior) => {
    scrollRef.scrollTo({ top: scrollRef.scrollHeight, behavior });
  };

  const handleScroll = () => {
    const distance =
      scrollRef.scrollHeight - scrollRef.scrollTop - scrollRef.clientHeight;
    setShowBackToBottom(distance > 100);
  };

  const who = createMemo(() => props.who);

  createEffect(
    () => props.history.at(-1),
    () => {
      if (!untrack(showBackToBottom)) {
        scrollToBottom("smooth");
      }
    },
  );

  return (
    <WhoContext value={who}>
      <div
        class="w-full h-full bg-black/50 z-4"
        onClick={() => {
          if (selectedBlock()) {
            setSelectedBlock(null);
          } else {
            props.onBackdropClick();
          }
        }}
      />
      <div class="justify-self-end z-5 w-70 h-full pt-12 pb-5 relative select-none min-h-0 touch-pan history-panel-bg">
        <div
          class="w-full h-full flex flex-col space-y-1.5 overflow-y-scroll pl-2 history-scrollbar"
          ref={scrollRef}
          onScroll={handleScroll}
        >
          <For each={props.history}>
            {(block) => (
              <Switch>
                <Match when={block.type === "boundary"}>{null}</Match>
                <Match
                  when={
                    (block.type === "changePhase" || block.type === "action") &&
                    block
                  }
                  keyed
                >
                  {(block) => <HistoryHint block={block} />}
                </Match>
                <Match when={block.type === "pocket"} keyed>
                  <div
                    class="w-full h-6 rounded-sm shrink-0 text-center text-3 font-bold line-height-5 b-2 bg-#b1ada8 b-white text-#212933 opacity-60 data-[selected]:opacity-100"
                    data-selected={selectedBlock() === block}
                    onClick={() => setSelectedBlock(block)}
                  >
                    {t("history.judgeAction")}
                  </div>
                </Match>
                <Match when={true}>
                  <HistoryBlockBox
                    block={block as HistoryEventBlock}
                    isSelected={selectedBlock() === block}
                    onClick={() => setSelectedBlock(block)}
                  />
                </Match>
              </Switch>
            )}
          </For>
        </div>
        <Show when={showBackToBottom()}>
          <button
            class={`absolute h-6 left-2 right-2 bottom-2 rounded-full
              bg-#e9e2d3 opacity-80 text-#3b4255 text-3 font-bold
              hover:b-white hover:b-2 hover:opacity-100`}
            onClick={() => scrollToBottom("instant")}
          >
            {t("history.jumpLatest")}
          </button>
        </Show>
      </div>
      <Show when={selectedBlock()} keyed>
        {(block) => (
          <HistoryBlockDetailPanel block={block as HistoryDetailBlock} />
        )}
      </Show>
    </WhoContext>
  );
}

function HistoryBlockHeader(props: { block: HistoryEventBlock }) {
  const who = useWho();
  const { t } = useUiContext();
  const definitionName = useDefinitionName();
  const selectOptionText = textWithReference();
  const imageId = () =>
    props.block.type === "triggered"
      ? props.block.masterOrCallerDefinitionId
      : getCallerId(props.block);
  const name = () => {
    const block = props.block;
    return block.type === "selectOption"
      ? selectOptionText(block.selectedTitle ?? block.prompt ?? "")
      : definitionName(imageId());
  };
  const description = () => {
    const block = props.block;
    switch (block.type) {
      case "switchOrChooseActive":
        return (
          <span class="text-3 text-#d4bc8e font-bold">
            {t("history.switchActive")}
          </span>
        );
      case "useSkill":
        return (
          <SkillTriggeredPart
            subtitle={t(
              block.skillType === "technique"
                ? "history.useTechnique"
                : "history.useSkill",
            )}
            imageId={block.skillDefinitionId}
            name={definitionName(block.skillDefinitionId)}
          />
        );
      case "triggered":
        if (!block.callerOrSkillDefinitionId) {
          return (
            <div class="text-3 text-#d4bc8e font-bold">
              {t("history.willTriggered")}
            </div>
          );
        }
        if (
          block.callerOrSkillDefinitionId === block.masterOrCallerDefinitionId
        ) {
          return (
            <CardDescriptionPart
              cardDefinitionId={block.masterOrCallerDefinitionId}
            />
          );
        }
        return (
          <SkillTriggeredPart
            subtitle={t("history.willTriggered")}
            imageId={block.callerOrSkillDefinitionId}
            name={definitionName(block.callerOrSkillDefinitionId)}
          />
        );
      case "playCard":
      case "elementalTuning":
        return (
          <CardDescriptionPart cardDefinitionId={block.cardDefinitionId} />
        );
      case "selectOption": {
        const text =
          typeof block.selectedTitle === "undefined"
            ? block.selectedKey
            : block.prompt;
        return (
          <p class="whitespace-pre-wrap break-words">
            {selectOptionText(text ?? "")}
          </p>
        );
      }
      case "selectCard":
        return (
          <span class="text-3 text-#d4bc8e font-bold">
            {t(
              block.who !== who()
                ? "history.oppTriggeredSelectEffect"
                : "history.myTriggeredSelectEffect",
            )}
          </span>
        );
    }
  };
  return (
    <div class="relative w-full bg-#2d333a rounded-t-md grid grid-cols-[3.625rem_1fr] self-start b-2 b-white/10 shrink-0">
      <div
        class="absolute top-1px left-1px w-3.5 h-3.5 rounded-lt bg-#806440 data-[opp]:bg-#48678b history-card-hint"
        data-opp={props.block.who !== who()}
      />
      <Show
        when={props.block.type === "selectOption" && props.block}
        keyed
        fallback={
          <HistoryCard
            definitionId={imageId()}
            class="grid-area-[1/1] w-10.5 h-18 m-2"
          />
        }
      >
        {(block) => (
          <HistoryOption
            image={block.selectedImage}
            class="grid-area-[1/1] w-10.5 h-18 m-2"
          />
        )}
      </Show>
      <div class="grid-area-[1/2] py-1.5 pr-2 min-w-0 flex flex-col text-2.5 text-#b2afa8">
        <div class="text-3.5 text-#fff3e0 font-bold whitespace-pre-wrap break-words">
          {name()}
        </div>
        {description()}
      </div>
    </div>
  );
}

function HistoryBlockDetailPanel(props: { block: HistoryDetailBlock }) {
  return (
    <div
      class={`justify-self-end mr-71 z-5 w-90 select-none
        p-3 pr-1 bg-#2f333b/98 b-#404a56 b-1 rounded`}
      onClick={(e) => e.stopPropagation()}
    >
      <div class="overflow-y-scroll max-h-120 flex flex-col gap-1 history-scrollbar">
        {props.block.type !== "pocket" && (
          <HistoryBlockHeader block={props.block} />
        )}
        <For each={props.block.children}>
          {(child) => (
            <Errored fallback={null}>
              <HistoryChild child={child} callerId={getCallerId(props.block)} />
            </Errored>
          )}
        </For>
      </div>
    </div>
  );
}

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

import { type AR } from "@gi-tcg/gts-runtime";
import { DiceType } from "@gi-tcg/typings";
import type { WeaponCardTag } from "../../base/entity";
import type { SkillDefinition } from "../../base/state";
import {
  type DefaultEntityVMMeta,
  EntityModel,
  EntityViewModel,
  type EntityVMMeta,
  type ThisWithType,
  type ICaller,
  type PushMetaVar,
  type TriggeredSkillVMMetaFromCard,
  type WithIdVMMeta,
} from "./entity";
import type { CharacterHandle, HandleT, StatusHandle } from "../../data/type";
import type {
  DetailedEventNames,
  StrictInitiativeSkillEventArg,
  TargetGetter,
} from "../../runtime/skill";
import { CombatFoodVM, FoodVM } from "./entity_auxilary";
import { $ } from "../../query";
import {
  DisposeSameVM,
  InitiativeSkillModel,
  initiativeSkillAttributes,
  type AttributeHelper,
  TriggeredSkillModel,
  TriggeredSkillViewModel,
  type DefaultDisposeSameVMMeta,
  type InitiativeSkillVMMeta,
  type TriggeredSkillVMMeta,
} from "./skill";
import type { SkillContext } from "../../runtime/skill_context";
import type { CharacterState } from "../../data";
import type { IUnorderedQuery } from "../../query/utils";
import type { Computed } from "../../utils";
import type { ReservedMeta } from "./reserved";
import type { InitiativeSkillEventArg } from "../../base/skill";
import type { Character } from "../../runtime/reactive/character";
import type { CustomEvent } from "../../base/custom_event";
import { techniqueAttributes } from "./technique";

const SATIATED_ID = 303300 as StatusHandle;

class OffStageTriggeredSkillModel extends TriggeredSkillModel {
  constructor(
    caller: ICaller,
    detailedEventName: DetailedEventNames | CustomEvent,
  ) {
    super(caller, detailedEventName);
    this.enableHandTriggering = true;
    this.enableOnStageTriggering = false;
  }
}

const OffStageTriggeredSkillViewModel = TriggeredSkillViewModel.extend(
  OffStageTriggeredSkillModel,
  (h) => ({
    enablePileTriggering: h.simpleAttribute({
      uniqueKey: "enablePileTriggering",
    })(function () {
      this.enablePileTriggering = true;
    }),
  }),
);

export type TalentRequirement = "action" | "actionSkill" | "active" | "none";

export type CardType = "eventCard" | "support" | "equipment";

class PlayCardSkillModel extends InitiativeSkillModel {
  constructor(private readonly card: CardModel) {
    super();
    this.skillType = "playCard";
  }

  override get contextOptions() {
    return this.card.contextOptions;
  }

  override get ownerType() {
    return this.card.type;
  }

  override shouldFast() {
    return !this.card.tags.includes("action");
  }
}

export class CardModel extends EntityModel {
  declare type: CardType;
  readonly playSkill = new PlayCardSkillModel(this);
  handSkills: SkillDefinition[] = [];
  doSameWhenDisposedSkillModel: TriggeredSkillModel | null = null;
  onlySelfHci = false;
  satiatedTarget: TargetGetter | null = null;

  constructor(type: CardType) {
    super(type);
    if (type === "equipment") {
      this.playSkill.targetGetters = [
        (ctx) => ctx.queryAll($.my.character).map((s) => s.latest()),
      ];
      this.setEquipmentPlayAction();
    } else if (type === "support") {
      this.setSupportPlayAction();
    }
  }

  private setEquipmentPlayAction(): void {
    this.playSkill.action = (c) => {
      for (const ch of c.eventArg.targets as Character<any>[]) {
        ch.equip(c.self.cast<"equipment">());
      }
      for (const operation of this.stagedOperations) {
        operation(c);
      }
    };
  }
  private setSupportPlayAction(): void {
    this.playSkill.action = (c) => {
      // 支援牌的目标是要弃置的支援区卡牌
      const [target] = c.eventArg.targets;
      if (target && c.query($.id(target.id))) {
        c.dispose(target, {
          reason: "targetOfSupportPlayed",
          direct: true,
        });
      }
      const self = c.self.cast<"support">();
      const newEntity = c.moveEntity(
        self,
        { who: c.self.who, type: "supports" },
        "createSupport",
      );
      if (newEntity) {
        for (const operation of this.stagedOperations) {
          operation(c);
        }
      } else {
        c.dispose(self, { direct: true, reason: "overflow" });
      }
    };
  }

  setTalentInfo(
    ch: CharacterHandle | CharacterHandle[],
    requires: TalentRequirement,
  ) {
    this.tags.push("talent");
    let extraCond: IUnorderedQuery = $.any;
    if (requires === "action" || requires === "actionSkill") {
      this.tags.push("action");
    }
    if (requires === "actionSkill") {
      // 出战行动的天赋牌，要求目标未被控制
      extraCond = $.not.has($.typeStatus.tag("disableSkill"));
    }
    const chs = Array.isArray(ch) ? ch : [ch];
    if (requires !== "none") {
      // 出战角色须为天赋角色
      this.playSkill.userFilters.push((c) =>
        chs.includes(c.query($.my.active)!.definition.id as CharacterHandle),
      );
    }
    const query = $.union(
      ...chs.map((c) => $.my.character.def(c).intersection(extraCond)),
    );
    this.playSkill.targetGetters = [
      function (ctx) {
        return ctx.queryAll(query).map((s) => s.latest());
      },
    ];
  }

  override getSkills(): SkillDefinition[] {
    this.playSkill.id ??= this.getSubId();
    if (this.type === "support" && this.tags.includes("adventureSpot")) {
      this.stagedOperations.push((c) => {
        c.emitEvent("onAdventure", c.rawState, c.self.latest());
      });
    }
    const satiatedTarget = this.satiatedTarget;
    if (satiatedTarget) {
      this.playSkill.postOperations.push((c) => {
        const targets = satiatedTarget(c as SkillContext<any>);
        for (const t of targets) {
          c.characterStatus(SATIATED_ID, t as CharacterState);
        }
      });
    }
    if (this.type === "eventCard" && !this.onlySelfHci) {
      this.playSkill.preOperations.push((c) => {
        c.dispose(c.self.cast<"eventCard">(), {
          reason: "eventCardPlayed",
          direct: true,
        });
      });
    }
    if (this.doSameWhenDisposedSkillModel) {
      this.doSameWhenDisposedSkillModel.action = this.playSkill.action;
      const disposeSkill =
        this.doSameWhenDisposedSkillModel.buildSkillDefinition();
      this.handSkills.push(disposeSkill);
    }
    return [
      ...this.handSkills,
      this.playSkill.buildSkillDefinition(),
      ...super.getSkills(),
    ];
  }
}

interface CardVMMeta extends InitiativeSkillVMMeta {
  readonly type: CardType;
  readonly isInitiativeSkill: boolean;
}

type DefaultCardVMMeta<Type extends CardType> = DefaultEntityVMMeta<Type> & {
  readonly callingArea: "offStage";
  readonly targetTypes: Type extends "equipment"
    ? readonly ["character"]
    : readonly [];
  readonly isInitiativeSkill: true;
  readonly stagedEventArgType: StrictInitiativeSkillEventArg<
    Type extends "equipment" ? readonly ["character"] : readonly []
  >;
};

type NoTargetSpecifiedThis<Meta extends CardVMMeta> = [
  Meta["targetTypes"],
] extends [readonly []]
  ? AR.This<Meta>
  : never;

function handTrigger(h: AttributeHelper<CardModel>) {
  return h.attribute<{
    <Meta extends CardVMMeta>(
      this: ThisWithType<Meta, "eventCard">,
      eventName: "selfDiscard",
      doSameMark: "=play",
    ): AR.With<typeof DisposeSameVM>;
    <Meta extends CardVMMeta>(
      this: ThisWithType<Meta, "eventCard">,
      eventName: "selfHandCardInserted",
      onlyMark: "only",
    ): AR.WithRewriteMeta<
      // rewrite meta to disable ~action
      Computed<
        Omit<Meta, "isInitiativeSkill"> & {
          readonly isInitiativeSkill: false;
        },
        CardVMMeta
      >,
      typeof OffStageTriggeredSkillViewModel,
      TriggeredSkillVMMetaFromCard<Meta, "selfHandCardInserted">
    >;
    <Meta extends CardVMMeta, const Event extends DetailedEventNames>(
      this: AR.This<Meta>,
      eventName: Event,
    ): AR.With<
      typeof OffStageTriggeredSkillViewModel,
      TriggeredSkillVMMetaFromCard<Meta, Event>
    >;
    mergeMeta<Meta extends CardVMMeta>(
      meta: Meta,
      innerMeta: DefaultDisposeSameVMMeta,
    ): Meta;
    mergeMeta<Meta extends CardVMMeta, InnerMeta extends TriggeredSkillVMMeta>(
      meta: Meta,
      innerMeta: InnerMeta,
    ): PushMetaVar<Meta, InnerMeta["variables"]>;
  }>((model, [eventName, maybeMark], subView) => {
    if (eventName === "selfDiscard" && maybeMark === "=play") {
      const skillModel = DisposeSameVM.parse(subView, model);
      skillModel.id = model.getSubId();
      skillModel.enableHandTriggering = true;
      model.doSameWhenDisposedSkillModel = skillModel;
    } else {
      const onlySelfHci =
        eventName === "selfHandCardInserted" && maybeMark === "only";
      const skillModel = OffStageTriggeredSkillViewModel.parse(
        subView,
        model,
        eventName,
      );
      skillModel.id = model.getSubId();
      if (onlySelfHci) {
        skillModel.postOperations.push((c) => {
          if (c.self.area.type !== "removedEntities") {
            c.dispose(c.self.cast<"eventCard">(), {
              reason: "eventCardDrawn",
              direct: true,
            });
          }
        });
        model.onlySelfHci = true;
      }
      const skillDef = skillModel.buildSkillDefinition();
      model.handSkills.push(skillDef);
    }
  });
}

const CardViewModel = EntityViewModel.extend(CardModel, (h) => ({
  ...initiativeSkillAttributes(h, (model) => model.playSkill),
  id: h.attribute<{
    <Meta extends EntityVMMeta, const Id extends number>(
      this: AR.This<Meta>,
      id: Id,
    ): AR.DoneRewriteMeta<WithIdVMMeta<Meta, Id>>;
    required(): true;
    uniqueKey(): "id";
    as<Meta extends EntityVMMeta>(
      this: AR.This<Meta>,
    ): HandleT<Meta["type"], Meta>;
    as(this: AR.This<ReservedMeta>): undefined;
  }>(
    (model, [id]) => {
      model.id = id;
      model.playSkill.id = model.getSubId();
    },
    (_, [id]) => id as any,
  ),
  undiscoverable: h.simpleAttribute({
    uniqueKey: "obtainable",
  })(function () {
    this.obtainable = false;
  }),

  legend: h.simpleAttribute({
    uniqueKey: "legend",
  })(function () {
    this.tags.push("legend");
    this.playSkill.cost.set(DiceType.Legend, 1);
  }),
  disableTuning: h.simpleAttribute({
    uniqueKey: "disableTuning",
  })(function () {
    this.disableTuning = true;
  }),
}));

export class EventCardViewModel extends CardViewModel.extend(
  CardModel,
  (h) => ({
    on: handTrigger(h),
    eventTalent: h.attribute<{
      <Meta extends CardVMMeta>(
        this: NoTargetSpecifiedThis<Meta>,
        who: CharacterHandle | CharacterHandle[],
        requires?: TalentRequirement,
      ): AR.DoneRewriteMeta<
        Computed<
          Omit<Meta, "targetTypes"> & {
            readonly targetTypes: readonly ["character"];
          },
          CardVMMeta
        >
      >;
      uniqueKey(): "type";
    }>((model, [who, requires = "action"]) => {
      model.obtainable = false;
      model.setTalentInfo(who, requires);
    }),
    food: h.attribute<{
      <Meta extends CardVMMeta>(
        this: NoTargetSpecifiedThis<Meta>,
      ): AR.WithRewriteMeta<
        Computed<
          Omit<Meta, "targetTypes"> & {
            readonly targetTypes: readonly ["character"];
          },
          CardVMMeta
        >,
        typeof FoodVM
      >;
      <Meta extends CardVMMeta>(
        this: NoTargetSpecifiedThis<Meta>,
        combat: "combat",
      ): AR.With<typeof CombatFoodVM>;
      uniqueKey(): "type";
    }>((model, [combat], subView) => {
      model.tags.push("food");
      if (combat) {
        model.satiatedTarget = function (ctx) {
          return ctx
            .queryAll($.my.character.exclude($.has.typeStatus.def(SATIATED_ID)))
            .map((s) => s.latest());
        };
        const options = CombatFoodVM.parse(subView);
        const satiatedFilter = options.satiatedFilter ?? "existsNot";
        if (satiatedFilter === "allNot") {
          model.playSkill.userFilters.push(
            (c) => !c.query($.my.character.has($.typeStatus.def(SATIATED_ID))),
          );
        } else if (satiatedFilter === "existsNot") {
          model.playSkill.userFilters.push((c) =>
            c.query($.my.character.exclude($.has.typeStatus.def(SATIATED_ID))),
          );
        }
      } else {
        const options = FoodVM.parse(subView);
        if (!options.noSatiated) {
          model.satiatedTarget = (c) => [
            (c.eventArg as InitiativeSkillEventArg).targets[0],
          ];
        }
        const injuredOnly = options.injuredOnly ?? false;
        model.playSkill.targetGetters.push((c) => {
          let query = $.my.character;
          if (injuredOnly && !c.state.versionBehavior.foodOmitInjuredOnly) {
            query = query.var("health", "<", "maxHealth");
          }
          return c
            .queryAll(query.exclude($.has.typeStatus.def(SATIATED_ID)))
            .map((s) => s.latest());
        });
      }
    }),
  }),
)
  .bind("eventCard")
  .narrow(null! as DefaultCardVMMeta<"eventCard">) {}

export class SupportViewModel extends CardViewModel.extend(CardModel, (h) => ({
  onInHand: handTrigger(h),
}))
  .bind("support")
  .narrow(null! as DefaultCardVMMeta<"support">) {}

export class EquipmentViewModel extends CardViewModel.extend(
  CardModel,
  (h) => ({
    ...techniqueAttributes(h),
    onInHand: handTrigger(h),
    weapon: h.simpleAttribute({ uniqueKey: "equipmentType" })(function (
      weaponType: WeaponCardTag,
    ) {
      this.tags.push("weapon", weaponType);
      this.playSkill.targetGetters = [
        (ctx) =>
          ctx.queryAll($.my.character.tag(weaponType)).map((s) => s.latest()),
      ];
    }),
    artifact: h.simpleAttribute({ uniqueKey: "equipmentType" })(function () {
      this.tags.push("artifact");
    }),
    technique: h.attribute<{
      <Meta extends CardVMMeta>(
        this: AR.This<Meta>,
      ): AR.DoneRewriteMeta<Meta & { technique: true }>;
      uniqueKey(): "equipmentType";
    }>((model) => {
      model.tags.push("technique");
    }),
    talent: h.simpleAttribute({ uniqueKey: "equipmentType" })(function (
      who: CharacterHandle | CharacterHandle[],
      requires: TalentRequirement = "actionSkill",
    ) {
      this.obtainable = false;
      this.setTalentInfo(who, requires);
    }),
  }),
)
  .bind("equipment")
  .narrow(null! as DefaultCardVMMeta<"equipment">) {}

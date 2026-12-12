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
  type PushMetaVar,
  type TriggeredSkillVMMetaFromEntity,
  type WithIdVMMeta,
} from "./entity";
import type {
  CharacterHandle,
  HandleT,
  StatusHandle,
  SupportHandle,
} from "../../data/type";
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
import { TechniqueViewModel, type TechniqueVMMeta } from "./technique";

const SATIATED_ID = 303300 as StatusHandle;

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
}

type DefaultCardVMMeta<Type extends CardType> = DefaultEntityVMMeta<Type> & {
  readonly callingArea: "offStage";
  readonly targetTypes: Type extends "equipment"
    ? readonly ["character"]
    : readonly [];
  readonly initiativeSkillMode: Type extends "eventCard" ? "custom" : "builtin";
  readonly stagedEventArgType: StrictInitiativeSkillEventArg<
    Type extends "equipment" ? readonly ["character"] : readonly []
  >;
};

type NoTargetSpecifiedThis<Meta extends CardVMMeta> = [
  Meta["targetTypes"],
] extends [readonly []]
  ? AR.This<Meta>
  : never;

const CardViewModel = EntityViewModel.extend(CardModel, (h) => ({
  ...initiativeSkillAttributes(h),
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
    on: h.attribute<{
      <Meta extends CardVMMeta>(
        this: AR.This<Meta>,
        eventName: "selfDiscard",
        doSameMark: "=play",
      ): AR.With<typeof DisposeSameVM>;
      <Meta extends CardVMMeta>(
        this: AR.This<Meta>,
        eventName: "selfHandCardInserted",
        onlyMark: "only",
      ): AR.WithRewriteMeta<
        Computed<
          Omit<Meta, "initiativeSkillMode"> & {
            readonly initiativeSkillMode: "disabled";
          },
          CardVMMeta
        >,
        typeof TriggeredSkillViewModel,
        TriggeredSkillVMMetaFromEntity<Meta, "selfHandCardInserted">
      >;
      <Meta extends CardVMMeta, const Event extends DetailedEventNames>(
        this: AR.This<Meta>,
        eventName: Event,
      ): AR.With<
        typeof TriggeredSkillViewModel,
        TriggeredSkillVMMetaFromEntity<Meta, Event>
      >;
      mergeMeta<Meta extends CardVMMeta>(
        meta: Meta,
        innerMeta: DefaultDisposeSameVMMeta,
      ): Meta;
      mergeMeta<
        Meta extends CardVMMeta,
        InnerMeta extends TriggeredSkillVMMeta,
      >(
        meta: Meta,
        innerMeta: InnerMeta,
      ): PushMetaVar<Meta, InnerMeta["variables"]>;
    }>((model, [eventName, maybeMark], subView) => {
      if (eventName === "selfDiscard" && maybeMark === "=play") {
        const skillModel = DisposeSameVM.parse(subView, model);
        skillModel.id = model.getSubId();
        model.doSameWhenDisposedSkillModel = skillModel;
      } else {
        const onlySelfHci =
          eventName === "selfHandCardInserted" && maybeMark === "only";
        const skillModel = TriggeredSkillViewModel.parse(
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
        model.handSkills.push(skillModel.buildSkillDefinition());
      }
    }),
    talent: h.attribute<{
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

export class SupportViewModel extends CardViewModel.extend(
  CardModel,
  (h) => ({
    adventureSpot: h.attribute<{
      <Meta extends CardVMMeta>(
        this: AR.This<Meta>,
      ): AR.DoneRewriteMeta<PushMetaVar<Meta, "exp">>;
    }>((model, []) => {
      model.obtainable = false;
      model.tags.push("adventureSpot");
      model.setVariable("exp", 1, { append: true });
    }),
    elementalBlessing: h.attribute<{
      (type1: DiceType, type2: DiceType): AR.Done;
    }>((model, [type1, type2]) => {
      model.obtainable = false;
      model.tags.push("blessing");
      const autoPlaySkill = new TriggeredSkillModel(model, "actionPhase");
      autoPlaySkill.id = model.getSubId();
      autoPlaySkill.enableHandTriggering = true;
      autoPlaySkill.enablePileTriggering = true;
      autoPlaySkill.userFilters.push(function (c) {
        if (c.self.area.type === "supports") {
          return false;
        }
        const elements = new Set(
          c.player.characters.flatMap((ch) => ch.element()),
        );
        return (
          elements.size === 2 && elements.has(type1) && elements.has(type2)
        );
      });
      autoPlaySkill.action = function (c) {
        const self = c.self.cast<"support">();
        // 若在牌库里，先抓到手上
        if (c.self.area.type === "pile") {
          c.drawCards(self);
        }
        // 若不在手上（爆牌），就啥也别干了
        if (c.self.area.type !== "hands") {
          return;
        }
        // 舍弃所有同名牌
        for (const card of c.queryAll(
          $.my.offStage.def(self.definition.id as SupportHandle),
        )) {
          c.discard(card);
        }
        c.createEntity("support", self.definition.id as SupportHandle, {
          who: c.self.area.who,
          type: "supports",
        });
        c.convertDice(type1, 2);
        c.convertDice(type2, 2);
      };
      model.skillList.push(autoPlaySkill.buildSkillDefinition());
    }),
  }),
)
  .bind("support")
  .narrow(null! as DefaultCardVMMeta<"support">) {}

export class EquipmentViewModel extends CardViewModel.extend(
  CardModel,
  (h) => ({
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
      <Meta extends TechniqueVMMeta>(
        this: AR.This<Meta>,
      ): AR.With<typeof TechniqueViewModel, Meta>;
      uniqueKey(): "equipmentType";
      mergeMeta<Meta, InnerMeta extends TechniqueVMMeta>(
        meta: Meta,
        innerMeta: InnerMeta,
      ): InnerMeta;
    }>((model, [], subView) => {
      model.tags.push("technique");
      TechniqueViewModel.parse(subView, model);
    }, TechniqueViewModel.bind(null!)),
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

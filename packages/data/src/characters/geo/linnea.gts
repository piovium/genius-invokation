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
  $,
  customEvent,
  DamageType,
  DiceType,
  Reaction,
} from "@gi-tcg/core/data";
import { SummonDMGBonus } from "../../commons.gts";

/**
 * @id 116140
 * @name 银色豚兽
 * @description
 * 结束阶段：治疗我方受伤最多的角色1点。
 * 我方其他召唤物造成伤害时：自身凶猛值+1。
 * 此卡牌被弃置时：如果可用次数为0，造成等同于凶猛值的物理伤害。
 * 可用次数：2
 */
define summon {
  id 116140 as SilverCapybaraSummon;
  since "v7.3.0";
  variable ferocity, 0;
  hint DamageType.Physical, ((c, e) => e.variables.ferocity);
  on endPhase {
    usage 2;
    :heal(1, $.macros.myMostInjured);
  };
  on dealDamage {
    when :(
      :e.firstSource.definition.type === "summon" &&
        :e.firstSource.id !== :self.id
    );
    :variables.ferocity++;
  };
  on selfDispose {
    when :( :variables.usage === 0 );
    :damage(DamageType.Physical, :variables.ferocity);
  };
};

/**
 * @id 116141
 * @name 露米·普通厉害形态
 * @description
 * 结束阶段：造成1点岩元素伤害。
 * 可用次数：1
 */
define summon {
  id 116141 as LumiStandardPowerForm;
  since "v7.3.0";
  hint DamageType.Geo, 1;
  on endPhase {
    usage 1;
    :damage(DamageType.Geo, 1);
  };
};

/**
 * @id 116142
 * @name 露米·超厉害形态
 * @description
 * 结束阶段：造成2点岩元素伤害。
 * 可用次数：1
 */
define summon {
  id 116142 as LumiSuperPowerForm;
  since "v7.3.0";
  hint DamageType.Geo, 2;
  on endPhase {
    usage 1;
    :damage(DamageType.Geo, 2);
  };
};

/**
 * @id 116145
 * @name 颜色罕见的豚兽
 * @description
 * 结束阶段：不进行任何行动。
 * 可用次数：2
 */
define summon {
  id 116145 as RarecoloredCapybara;
  since "v7.3.0";
  on endPhase {
    usage 2;
  };
};

const FierceCompanionSummonTriggerDamage = customEvent(
  "FierceCompanionSummon/triggerDamage",
);
const FierceCompanionSummonConsumeUsage = customEvent(
  "FierceCompanionSummon/consumeUsage",
);

/**
 * @id 116148
 * @name 凶猛伙伴
 * @description
 * 结束阶段：造成2点物理伤害，然后触发此卡牌以外我方全体召唤物的结束阶段效果。
 * 可用次数：1
 */
define summon {
  id 116148 as FierceCompanionSummon;
  since "v7.3.0";
  hint DamageType.Physical, 2;
  on endPhase {
    :emitCustomEvent(FierceCompanionSummonTriggerDamage);
    for (const summon of :queryAll($.my.summon.exclude(:self))) {
      :triggerEndPhaseSkill(summon);
    }
    :emitCustomEvent(FierceCompanionSummonConsumeUsage);
  };
  on FierceCompanionSummonTriggerDamage {
    :damage(DamageType.Physical, 2);
  };
  on FierceCompanionSummonConsumeUsage {
    usage 1;
  };
};

/**
 * @id 116143
 * @name 露米，以超厉害形态出击！
 * @cost
 * @description
 * 我方场上不存在露米时可用。
 * 召唤露米·超厉害形态。
 * （露米·超厉害形态：结束阶段：造成2点岩元素伤害。
 * 可用次数：1）
 */
define eventCard {
  id 116143 as LumiUnleashesAnImpressiveStrike;
  since "v7.3.0";
  undiscoverable;
  filter :(
    !:query(
      $.union(
        $.my.summon.def(LumiStandardPowerForm),
        $.my.summon.def(LumiSuperPowerForm),
      ),
    )
  );
  :summon(LumiSuperPowerForm);
};

/**
 * @id 116144
 * @name 露米，以究极厉害形态出击！
 * @cost
 * @description
 * 我方场上不存在露米时可用。
 * 造成3点岩元素伤害。
 * 召唤露米·普通厉害形态。
 * （露米·普通厉害形态：结束阶段：造成1点岩元素伤害。
 * 可用次数：1）
 */
define eventCard {
  id 116144 as LumiUnleashesASuperduperImpressiveStrike;
  since "v7.3.0";
  undiscoverable;
  filter :(
    !:query(
      $.union(
        $.my.summon.def(LumiStandardPowerForm),
        $.my.summon.def(LumiSuperPowerForm),
      ),
    )
  );
  :damage(DamageType.Geo, 3);
  :summon(LumiStandardPowerForm);
};

/**
 * @id 116146
 * @name 友善伙伴
 * @cost 1*Aligned
 * @description
 * 选一个我方召唤物，使其可用次数+1。然后立刻触发其结束阶段效果。
 */
define eventCard {
  id 116146 as FriendlyCompanion;
  since "v7.3.0";
  cost DiceType.Aligned, 1;
  undiscoverable;
  addTarget $.my.summon;
  :abortPreview();
  :e.targets[0].addVariable("usage", 1);
  :triggerEndPhaseSkill(:e.targets[0]);
};

/**
 * @id 116147
 * @name 凶猛伙伴
 * @cost 1*Aligned
 * @description
 * 召唤凶猛伙伴。
 * （凶猛伙伴：结束阶段：造成2点物理伤害，然后触发此卡牌以外我方全体召唤物的结束阶段效果。
 * 可用次数：1）
 */
define eventCard {
  id 116147 as FierceCompanion;
  since "v7.3.0";
  cost DiceType.Aligned, 1;
  undiscoverable;
  :summon(FierceCompanionSummon);
};

/**
 * @id 116149
 * @name 银色豚兽
 * @cost
 * @description
 * 召唤银色豚兽。
 * （银色豚兽：结束阶段：治疗我方受伤最多的角色1点。
 * 我方其他召唤物造成伤害时：自身凶猛值+1。
 * 此卡牌被弃置时：如果可用次数为0，造成等同于凶猛值的物理伤害。
 * 可用次数：2）
 */
define eventCard {
  id 116149 as SilverCapybara;
  since "v7.3.0";
  undiscoverable;
  :summon(SilverCapybaraSummon);
};

/**
 * @id 16141
 * @name 捕获方案
 * @cost 1*Geo, 2*Void
 * @description
 * 造成2点物理伤害。
 */
define skill {
  id 16141 as CaptureProtocol;
  skillType normal;
  cost DiceType.Geo, 1;
  cost DiceType.Void, 2;
  :damage(DamageType.Physical, 2);
};

/**
 * @id 16142
 * @name 对策·露米呀吼吼！
 * @cost 2*Geo
 * @description
 * 生成手牌露米，以超厉害形态出击！。如果手牌中已有露米，以超厉害形态出击！，则改为将随机1张露米，以超厉害形态出击！转化为露米，以究极厉害形态出击！。
 */
define skill {
  id 16142 as CountermeasureLumisBattleCry;
  skillType elemental;
  cost DiceType.Geo, 2;
  const target = :random(
    :player.hands.filter(
      (card) => card.definition.id === LumiUnleashesAnImpressiveStrike,
    ),
  );
  if (target) {
    :transformDefinition(target, LumiUnleashesASuperduperImpressiveStrike);
  } else {
    :createHandCard(LumiUnleashesAnImpressiveStrike);
  }
};

/**
 * @id 16143
 * @name 备忘·绝境生存指南
 * @cost 3*Geo, 2*Energy
 * @description
 * 造成3点岩元素伤害，治疗我方全体角色1点，生成手牌露米，以超厉害形态出击！。
 */
define skill {
  id 16143 as MemoSurvivalGuideInExtremeConditions;
  skillType burst;
  cost DiceType.Geo, 3;
  cost DiceType.Energy, 2;
  :damage(DamageType.Geo, 3);
  :heal(1, $.my.character);
  :createHandCard(LumiUnleashesAnImpressiveStrike);
};

/**
 * @id 16144
 * @name 月兆祝赐·栖地考察
 * @cost
 * @description
 * 【被动】本局游戏中，敌方受到结晶(水)反应时，改为月结晶反应。
 * 双方「召唤物」入场后：我方获得召唤物伤害增加。（每回合1次）
 */
define skill {
  id 16144 as MoonsignBenedictionHabitatSurvey;
  skillType passive {
    on entityEnter {
      listenTo all;
      when :( :e.entity.definition.type === "summon" );
      usage perRound, 1 { name usagePerRound1; };
      :combatStatus(SummonDMGBonus);
    };
  };
};

/**
 * @id 16145
 * @name 月兆祝赐·栖地考察
 * @cost
 * @description
 * 【被动】本局游戏中，敌方受到结晶(水)反应时，改为月结晶反应。
 * 双方「召唤物」入场后：我方获得召唤物伤害增加。（每回合1次）
 */
define skill {
  id 16145 as MoonsignBenedictionHabitatSurvey01;
  skillType passive {
    reserved;
  };
};

/**
 * @id 1614
 * @name 莉奈娅
 * @hp 11
 * @energy 2
 * @description
 * 识谶循途，亦抵仙乡。
 */
define character {
  id 1614 as Linnea;
  since "v7.3.0";
  tags geo, bow, nodkrai;
  health 11;
  energy 2;
  skills CaptureProtocol,
    CountermeasureLumisBattleCry,
    MemoSurvivalGuideInExtremeConditions,
    MoonsignBenedictionHabitatSurvey;
  enabledLunarReactions Reaction.LunarCrystallizeHydro;
};

/**
 * @id 216141
 * @name 大师级的冒险者
 * @cost 1*Geo, 1*Void
 * @description
 * 战斗行动：我方出战角色为莉奈娅时，装备此牌。
 * 莉奈娅装备此牌后，在敌方场上召唤颜色罕见的豚兽，并立即使用一次捕获方案。
 * 装备有此牌的莉奈娅在场时，我方莉奈娅使用捕获方案时，少花费2个无色元素（每回合1次），并且我方莉奈娅使用捕获方案后，使敌方场上随机召唤物可用次数-1，基于目标召唤物生成一张手牌。
 * 选中目标为颜色罕见的豚兽时，生成手牌银色豚兽。
 * 选中目标为其他召唤物且其可用次数至少为2时，生成手牌友善伙伴。
 * 选中目标为其他召唤物且其可用次数少于2时，生成手牌凶猛伙伴。
 * （牌组中包含莉奈娅，才能加入牌组）
 */
define equipment {
  id 216141 as MasterAdventurer;
  since "v7.3.0";
  cost DiceType.Geo, 1;
  cost DiceType.Void, 1;
  talent Linnea;
  on staged {
    :summon(RarecoloredCapybara, "opp");
    :useSkill(CaptureProtocol);
  };
  on deductVoidDiceSkill {
    when :( :e.action.skill.definition.id === CaptureProtocol );
    usage perRound, 1;
    :e.deductVoidCost(2);
  };
  on useSkill {
    when :( :e.skill.definition.id === CaptureProtocol );
    :abortPreview();
    const target = :random(:queryAll($.opp.summon));
    if (target) {
      const card =
        target.definition.id === RarecoloredCapybara
          ? SilverCapybara
          : (target.getVariable("usage") ?? 0) >= 2
            ? FriendlyCompanion
            : FierceCompanion;
      target.consumeUsage();
      :createHandCard(card);
    }
  };
};

// Copyright (C) 2024-2025 Guyutongxue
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
  DamageType,
  type SummonHandle,
  type CardHandle,
  DiceType,
} from "@gi-tcg/core/data";

/**
 * @id 127022
 * @name 增殖生命体
 * @description
 * 结束阶段：造成1点草元素伤害。
 * 可用次数：1
 */
define summon {
  id 127022 as ProliferatedOrganism01;
  hint DamageType.Dendro, 1;
  on endPhase {
    usage 1;
    :damage(DamageType.Dendro, 1);
  };
};

/**
 * @id 127023
 * @name 增殖生命体
 * @description
 * 结束阶段：造成1点草元素伤害。
 * 可用次数：1
 */
define summon {
  id 127023 as ProliferatedOrganism02;
  hint DamageType.Dendro, 1;
  on endPhase {
    usage 1;
    :damage(DamageType.Dendro, 1);
  };
};

/**
 * @id 127024
 * @name 增殖生命体
 * @description
 * 结束阶段：造成1点草元素伤害。
 * 可用次数：1
 */
define summon {
  id 127024 as ProliferatedOrganism03;
  hint DamageType.Dendro, 1;
  on endPhase {
    usage 1;
    :damage(DamageType.Dendro, 1);
  };
};

/**
 * @id 127025
 * @name 增殖生命体
 * @description
 * 结束阶段：造成1点草元素伤害。
 * 可用次数：1
 */
define summon {
  id 127025 as ProliferatedOrganism04;
  hint DamageType.Dendro, 1;
  on endPhase {
    usage 1;
    :damage(DamageType.Dendro, 1);
  };
};

/**
 * @id 127021
 * @name 唤醒眷属
 * @cost 2*Dendro
 * @description
 * 打出此牌或舍弃此牌时：召唤一个独立的增殖生命体。
 */
define card {
  id 127021 as AwakenMyKindred;
  undiscoverable;
  cost DiceType.Dendro, 2;
  on selfDiscard, "=play";
  if (!:query($.my.summon.def(ProliferatedOrganism01))) {
    :summon(ProliferatedOrganism01);
  } else if (!:query($.my.summon.def(ProliferatedOrganism02))) {
    :summon(ProliferatedOrganism02);
  } else if (!:query($.my.summon.def(ProliferatedOrganism03))) {
    :summon(ProliferatedOrganism03);
  } else {
    :summon(ProliferatedOrganism04);
  }
};

/**
 * @id 127028
 * @name 绿洲之庇护
 * @description
 * 提供1点护盾，保护所附属角色。
 */
define status {
  id 127028 as OasissAegis;
  shield 1;
};

/**
 * @id 127027
 * @name 重燃的绿洲之心
 * @description
 * 所附属角色造成的伤害+3。
 * 所附属角色使用技能后：移除我方场上的绿洲之滋养，每移除1层就治疗所附属角色1点。
 */
define status {
  id 127027 as ReignitedHeartOfOasis;
  on increaseSkillDamage {
    :e.increaseDamage(3);
  };
  on useSkill {
    const nourishment = :query($.my.combatStatus.def(OasisNourishment));
    if (nourishment) {
      const usage = nourishment.variables.usage;
      nourishment.dispose();
      :heal(usage, :self.master);
    }
  };
};

/**
 * @id 127029
 * @name 绿洲之心
 * @description
 * 我方召唤4个增殖生命体后，我方阿佩普的绿洲守望者附属重燃的绿洲之心，并获得1点护盾。
 */
define combatStatus {
  id 127029 as HeartOfOasis;
  variable organismCount, 0;
  on entityEnter {
    when :(
      (
        [
          ProliferatedOrganism01,
          ProliferatedOrganism02,
          ProliferatedOrganism03,
          ProliferatedOrganism04,
        ] as SummonHandle[]
      ).includes(:e.entity.definition.id as SummonHandle)
    );
    listenTo samePlayer;
    :variables.organismCount += 1;
    if (:variables.organismCount === 4) {
      const apep = :query($.my.character.def(GuardianOfApepsOasis));
      apep?.addStatus(ReignitedHeartOfOasis);
      apep?.addStatus(OasissAegis);
      :dispose();
    }
  };
};

/**
 * @id 127026
 * @name 绿洲之滋养
 * @description
 * 我方打出唤醒眷属时：少花费1个元素骰。
 * 可用次数：1（可叠加到3）
 */
define combatStatus {
  id 127026 as OasisNourishment;
  on deductOmniDiceCard {
    when :( :e.action.skill.caller.definition.id === AwakenMyKindred );
    usage 1 {
      append 3;
    };
    :e.deductOmniCost(1);
  };
};

/**
 * @id 27021
 * @name 失乡重击
 * @cost 1*Dendro, 2*Void
 * @description
 * 造成2点物理伤害。
 */
define skill {
  id 27021 as StrikeOfTheDispossessed;
  skillType normal;
  cost DiceType.Dendro, 1;
  cost DiceType.Void, 2;
  :damage(DamageType.Physical, 2);
};

/**
 * @id 27022
 * @name 生命流束
 * @cost 3*Dendro
 * @description
 * 造成2点草元素伤害，抓1张唤醒眷属，生成1层绿洲之滋养。
 */
define skill {
  id 27022 as LifeStream;
  skillType elemental;
  cost DiceType.Dendro, 3;
  :damage(DamageType.Dendro, 2);
  :drawCards(1, { withDefinition: AwakenMyKindred });
  :combatStatus(OasisNourishment, "my");
};

/**
 * @id 27023
 * @name 终景迸落
 * @cost 3*Dendro, 2*Energy
 * @description
 * 造成4点草元素伤害，抓1张唤醒眷属，生成2层绿洲之滋养。
 */
define skill {
  id 27023 as TheEndFalls;
  skillType burst;
  cost DiceType.Dendro, 3;
  cost DiceType.Energy, 2;
  :damage(DamageType.Dendro, 4);
  :drawCards(1, { withDefinition: AwakenMyKindred });
  :combatStatus(OasisNourishment, "my", {
    overrideVariables: { usage: 2 },
  });
};

/**
 * @id 27024
 * @name 增殖感召
 * @cost
 * @description
 * 【被动】战斗开始时，生成5张唤醒眷属，随机放入牌库。我方召唤4个增殖生命体后，此角色附属重燃的绿洲之心，并获得1点护盾。
 */
define skill {
  id 27024 as InvokationOfPropagation;
  skillType passive {
    variable organismCount, 0;
    on selfActivated {
      usage 1 { name "activatedUsage"; };
      :createPileCards(AwakenMyKindred, 5, "random");
      :combatStatus(HeartOfOasis);
    };
  };
};

/**
 * @id 2702
 * @name 阿佩普的绿洲守望者
 * @hp 10
 * @energy 2
 * @description
 * 阿佩普曾独自沉溺于末日的风景当中。所有的人、神、龙、走兽、飞鸟与游鱼，所有记忆、智慧、话语与仇恨将都磨为无色尘粉，最后一轮明月之光则化作白焰之雨落在荒土之上。
 * ……
 * 阿佩普曾视沙海之底为自己的墓场，而非失乡之王的行宫。「智慧」的毒很快就会让它从无数个月亮的仇恨与愤怒中解脱。它已经对终末缺乏颜色的景象感到厌倦了。直到最终年轻的神明与金色的旅人让它再度回想起，即便自己曾经主宰的青绿土地已经化作饰金的荒原，即便自己与子嗣为了在其中生存而变得扭曲丑陋，但它的心中始终珍藏着那一角绿洲的景象。
 */
define character {
  id 2702 as GuardianOfApepsOasis;
  since "v4.7.0";
  tags dendro, monster;
  health 10;
  energy 2;
  skills StrikeOfTheDispossessed,
    LifeStream,
    TheEndFalls,
    InvokationOfPropagation;
};

/**
 * @id 227021
 * @name 万千子嗣
 * @cost 2*Dendro
 * @description
 * 入场时：生成4张唤醒眷属，随机置入我方牌库。
 * 装备有此牌的阿佩普的绿洲守望者在场时:我方增殖生命体造成的伤害+1。
 * （牌组中包含阿佩普的绿洲守望者，才能加入牌组）
 */
define card {
  id 227021 as AThousandYoung;
  since "v4.7.0";
  cost DiceType.Dendro, 2;
  talent GuardianOfApepsOasis, none {
    on staged {
      :createPileCards(AwakenMyKindred, 4, "random");
    };
    on increaseDamage {
      when :(
        (
          [
            ProliferatedOrganism01,
            ProliferatedOrganism02,
            ProliferatedOrganism03,
            ProliferatedOrganism04,
          ] as SummonHandle[]
        ).includes(:e.source.definition.id as SummonHandle)
      );
      listenTo samePlayer;
      :e.increaseDamage(1);
    };
  };
};

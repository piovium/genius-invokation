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
  Aura,
  DamageType,
  DiceType,
  Reaction,
  flip,
} from "@gi-tcg/core/data";
import {
  BurningFlame,
  CatalyzingField,
  Frozen,
  NoTuningAllowed,
  Shield,
} from "../../commons.gts";

/**
 * @id 303041
 * @name 超导祝佑·极寒
 * @description
 * 投掷阶段：总是投出2个冰元素骰和2个雷元素骰。
 * 敌方受到物理伤害或冰元素伤害后：赋予敌方随机1张手牌不可调和和费用增加。（每回合2次）
 */
define support {
  id 303041 as SuperconductBlessingDeepFreeze;
  cost DiceType.Cryo, 1;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Cryo, 2);
    :e.fixDice(DiceType.Electro, 2);
  };
  on damaged {
    when :(
      !:e.target.isMine() &&
        (:e.types.includes(DamageType.Physical) ||
          :e.types.includes(DamageType.Cryo))
    );
    listenTo all;
    usage perRound, 2;
    const target = :random(:oppPlayer.hands);
    if (target) {
      :attach(NoTuningAllowed, target);
      :attachCostIncrease(target);
    }
  };
};

/**
 * @id 303042
 * @name 超导祝佑·电冲
 * @description
 * 投掷阶段：总是投出2个冰元素骰和2个雷元素骰。
 * 我方触发超导反应后：敌方生命值最高的一名角色受到1点穿透伤害。（每回合3次）
 */
define support {
  id 303042 as SuperconductBlessingElectricSurge;
  cost DiceType.Electro, 1;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Cryo, 2);
    :e.fixDice(DiceType.Electro, 2);
  };
  on dealReaction {
    when :( :e.type === Reaction.Superconduct );
    usage perRound, 3;
    :damage(DamageType.Piercing, 1, $.macros.oppMaxHealth);
  };
};

/**
 * @id 331004
 * @name 元素幻变：超导祝佑
 * @cost 2*Aligned
 * @description
 * 元素幻变：冰元素雷元素
 * 投掷阶段：总是投出2个冰元素骰和2个雷元素骰。
 * 我方触发超导反应后：弃置此牌并从超导祝佑·极寒和超导祝佑·电冲中挑选一项加入手牌。
 */
define support {
  id 331004 as ElementalTransfigurationSuperconductBlessing;
  since "v6.4.0";
  cost DiceType.Aligned, 2;
  undiscoverable;
  elementalBlessing DiceType.Cryo, DiceType.Electro;
  on roll {
    :e.fixDice(DiceType.Cryo, 2);
    :e.fixDice(DiceType.Electro, 2);
  };
  on dealReaction {
    when :( :e.type === Reaction.Superconduct );
    :selectAndCreateHandCard([
      SuperconductBlessingDeepFreeze,
      SuperconductBlessingElectricSurge,
    ]);
    :dispose();
  };
};

/**
 * @id 303053
 * @name 蒸发祝佑·狂浪（生效中）
 * @description
 * 所附属角色下次造成的伤害+1。
 */
define status {
  id 303053 as VaporizeBlessingRagingWavesInEffect;
  once increaseSkillDamage {
    :e.increaseDamage(1);
  };
};

/**
 * @id 303051
 * @name 蒸发祝佑·狂浪
 * @description
 * 投掷阶段：总是投出2个水元素骰和2个火元素骰。
 * 我方触发蒸发反应后：治疗我方生命值最低的角色1点，并使其下次造成的伤害+1。（每回合2次）
 */
define support {
  id 303051 as VaporizeBlessingRagingWaves;
  cost DiceType.Hydro, 2;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Hydro, 2);
    :e.fixDice(DiceType.Pyro, 2);
  };
  on dealReaction {
    when :( :e.type === Reaction.Vaporize );
    usage perRound, 2;
    const targetCh = :query($.macros.myMinHealth);
    if (targetCh) {
      :heal(1, targetCh);
      :characterStatus(VaporizeBlessingRagingWavesInEffect, targetCh);
    }
  };
};

/**
 * @id 303052
 * @name 蒸发祝佑·炽燃
 * @description
 * 投掷阶段：总是投出2个水元素骰和2个火元素骰。
 * 我方火元素角色使用「元素战技」时：少花费1个元素骰。（每回合2次）
 */
define support {
  id 303052 as VaporizeBlessingSearingBurn;
  cost DiceType.Pyro, 2;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Hydro, 2);
    :e.fixDice(DiceType.Pyro, 2);
  };
  on deductOmniDiceSkill {
    when :(
      :e.isSkillType("elemental") &&
        :e.action.skill.caller.cast<"character">().element() === DiceType.Pyro
    );
    usage perRound, 2;
    :e.deductOmniCost(1);
  };
};

/**
 * @id 331005
 * @name 元素幻变：蒸发祝佑
 * @cost 2*Aligned
 * @description
 * 元素幻变：水元素火元素
 * 投掷阶段：总是投出2个水元素骰和2个火元素骰。
 * 我方触发蒸发反应后：弃置此牌并从蒸发祝佑·狂浪和蒸发祝佑·炽燃中挑选一项加入手牌。
 */
define support {
  id 331005 as ElementalTransfigurationVaporizeBlessing;
  since "v6.4.0";
  cost DiceType.Aligned, 2;
  undiscoverable;
  elementalBlessing DiceType.Hydro, DiceType.Pyro;
  on roll {
    :e.fixDice(DiceType.Hydro, 2);
    :e.fixDice(DiceType.Pyro, 2);
  };
  on dealReaction {
    when :( :e.type === Reaction.Vaporize );
    :selectAndCreateHandCard([
      VaporizeBlessingRagingWaves,
      VaporizeBlessingSearingBurn,
    ]);
    :dispose();
  };
};

/**
 * @id 303061
 * @name 绽放祝佑·甘露
 * @description
 * 投掷阶段：总是投出2个水元素骰和2个草元素骰。
 * 每回合第2次打出卡牌后：我方受伤最多的角色获得2点额外最大生命值。
 */
define support {
  id 303061 as BloomBlessingAmrita;
  cost DiceType.Hydro, 2;
  undiscoverable;
  variable playCount, 0;
  on roll {
    :e.fixDice(DiceType.Hydro, 2);
    :e.fixDice(DiceType.Dendro, 2);
  };
  on playCard {
    when :<boolean>( :e.card.definition.id !== BloomBlessingAmrita );
    :variables.playCount += 1;
    if (:variables.playCount === 2) {
      const target = :query($.macros.myMostInjured);
      if (target) {
        :increaseMaxHealth(2, target);
      }
    }
  };
  on roundEnd {
    :variables.playCount = 0;
  };
};

/**
 * @id 303062
 * @name 绽放祝佑·蔓生
 * @description
 * 投掷阶段：总是投出2个水元素骰和2个草元素骰。
 * 我方触发元素反应后：造成1点水元素伤害。（每回合1次）
 */
define support {
  id 303062 as BloomBlessingOvergrow;
  cost DiceType.Dendro, 2;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Hydro, 2);
    :e.fixDice(DiceType.Dendro, 2);
  };
  on dealReaction {
    usage perRound, 1;
    :damage(DamageType.Hydro, 1, $.macros.oppActivePrioritized);
  };
};

/**
 * @id 331006
 * @name 元素幻变：绽放祝佑
 * @cost 2*Aligned
 * @description
 * 元素幻变：水元素草元素
 * 投掷阶段：总是投出2个水元素骰和2个草元素骰。
 * 我方触发绽放或月绽放反应后：弃置此牌并从绽放祝佑·甘露和绽放祝佑·蔓生中挑选一项加入手牌。
 */
define support {
  id 331006 as ElementalTransfigurationBloomBlessing;
  since "v6.5.0";
  cost DiceType.Aligned, 2;
  undiscoverable;
  elementalBlessing DiceType.Hydro, DiceType.Dendro;
  on roll {
    :e.fixDice(DiceType.Hydro, 2);
    :e.fixDice(DiceType.Dendro, 2);
  };
  on dealReaction {
    when :( :e.type === Reaction.Bloom || :e.type === Reaction.LunarBloom );
    :selectAndCreateHandCard([BloomBlessingAmrita, BloomBlessingOvergrow]);
    :dispose();
  };
};

/**
 * @id 303071
 * @name 火岩祝佑·回火
 * @description
 * 投掷阶段：总是投出2个火元素骰和2个岩元素骰。
 * 我方场上存在护盾角色状态或护盾出战状态时，造成的火元素伤害和岩元素伤害+1。（每回合3次）
 */
define support {
  id 303071 as LavaBlessingTurnfire;
  cost DiceType.Pyro, 2;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Pyro, 2);
    :e.fixDice(DiceType.Geo, 2);
  };
  on increaseDamage {
    when :{
      if (
        !([DamageType.Pyro, DamageType.Geo] as DamageType[]).includes(:e.type)
      ) {
        return false;
      }
      return !!:query(
        $.union(
          $.my.typeStatus.tag("shield"),
          $.my.combatStatus.tag("shield"),
        ),
      );
    };
    usage perRound, 3;
    :e.increaseDamage(1);
  };
};

/**
 * @id 303072
 * @name 火岩祝佑·重熔
 * @description
 * 投掷阶段：总是投出2个火元素骰和2个岩元素骰。
 * 敌方受到火元素伤害或岩元素伤害后：生成2层护盾。（每回合1次）
 */
define support {
  id 303072 as LavaBlessingRemelting;
  cost DiceType.Geo, 3;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Pyro, 2);
    :e.fixDice(DiceType.Geo, 2);
  };
  on damaged {
    when :(
      !:e.target.isMine() &&
        (:e.types.includes(DamageType.Pyro) ||
          :e.types.includes(DamageType.Geo))
    );
    listenTo all;
    usage perRound, 1;
    :combatStatus(Shield, "my", {
      overrideVariables: {
        shield: 2,
      },
    });
  };
};

/**
 * @id 331007
 * @name 元素幻变：火岩祝佑
 * @cost 2*Aligned
 * @description
 * 元素幻变：火元素岩元素
 * 投掷阶段：总是投出2个火元素骰和2个岩元素骰。
 * 我方触发结晶（火）反应后：弃置此牌并从火岩祝佑·回火和火岩祝佑·重熔中挑选一项加入手牌。
 */
define support {
  id 331007 as ElementalTransfigurationLavaBlessing;
  since "v6.5.0";
  cost DiceType.Aligned, 2;
  undiscoverable;
  elementalBlessing DiceType.Pyro, DiceType.Geo;
  on roll {
    :e.fixDice(DiceType.Pyro, 2);
    :e.fixDice(DiceType.Geo, 2);
  };
  on dealReaction {
    when :( :e.type === Reaction.CrystallizePyro );
    :selectAndCreateHandCard([LavaBlessingTurnfire, LavaBlessingRemelting]);
    :dispose();
  };
};

/**
 * @id 303081
 * @name 冰草祝佑·棘霜
 * @description
 * 投掷阶段：总是投出2个冰元素骰和2个草元素骰。
 * 结束阶段：对敌方附着有冰元素或草元素的角色造成2点穿透伤害，然后移除其冰元素和草元素附着。
 */
define support {
  id 303081 as RimegrassBlessingThornFrost;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Cryo, 2);
    :e.fixDice(DiceType.Dendro, 2);
  };
  on endPhase {
    // 冰草共存会被打两下是刻意的游戏设计
    for (const aura of [Aura.Cryo, Aura.Dendro] as Aura[]) {
      const targets = :oppPlayer.characters.filter((ch) =>
        [aura, Aura.CryoDendro].includes(ch.aura),
      );
      for (const target of targets) {
        :damage(DamageType.Piercing, 2, target);
        :cleanAura(aura, target);
      }
    }
  };
};

/**
 * @id 303082
 * @name 冰草祝佑·寒蔓
 * @description
 * 投掷阶段：总是投出2个冰元素骰和2个草元素骰。
 * 我方使用技能后，如果敌方出战角色附着冰元素和草元素：移除敌方出战角色冰元素附着，造成2点草元素伤害，抓1张牌，治疗我方受伤最多的角色1点。（每回合2次）
 */
define support {
  id 303082 as RimegrassBlessingColdVine;
  cost DiceType.Dendro, 1;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Cryo, 2);
    :e.fixDice(DiceType.Dendro, 2);
  };
  on useSkill {
    when :( :query($.opp.active)?.aura === Aura.CryoDendro );
    usage perRound, 2;
    :cleanAura(Aura.Cryo, $.opp.active);
    :damage(DamageType.Dendro, 2);
    :drawCards(1);
    :heal(1, $.macros.myMostInjured);
  };
};

/**
 * @id 331008
 * @name 元素幻变：冰草祝佑
 * @cost 2*Aligned
 * @description
 * 元素幻变：冰元素草元素
 * 投掷阶段：总是投出2个冰元素骰和2个草元素骰。
 * 我方选择行动前，如果存在敌方角色同时附着冰元素与草元素：弃置此牌并从冰草祝佑·棘霜和冰草祝佑·寒蔓中挑选一项加入手牌。
 */
define support {
  id 331008 as ElementalTransfigurationRimegrassBlessing;
  since "v6.6.0";
  cost DiceType.Aligned, 2;
  undiscoverable;
  elementalBlessing DiceType.Cryo, DiceType.Dendro;
  on roll {
    :e.fixDice(DiceType.Cryo, 2);
    :e.fixDice(DiceType.Dendro, 2);
  };
  on beforeAction {
    when :( :query($.opp.character.var("aura", Aura.CryoDendro)) );
    :selectAndCreateHandCard([
      RimegrassBlessingThornFrost,
      RimegrassBlessingColdVine,
    ]);
    :dispose();
  };
};

/**
 * @id 303091
 * @name 雷风祝佑·疾霆
 * @description
 * 投掷阶段：总是投出2个雷元素骰和2个风元素骰。
 * 结束阶段：敌方每有一个角色附着雷元素，我方一名角色获得1点充能（出战角色优先）。
 */
define support {
  id 303091 as StormgaleBlessingSwiftBolt;
  cost DiceType.Electro, 1;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Electro, 2);
    :e.fixDice(DiceType.Anemo, 2);
  };
  on endPhase {
    void 0;
    const count = :queryAll($.opp.character.var("aura", Aura.Electro)).length;
    for (let i = 0; i < count; i++) {
      :query($.macros.myFirstEnergyNotFull)?.gainEnergy(1);
    }
  };
};

/**
 * @id 303092
 * @name 雷风祝佑·罡风
 * @description
 * 投掷阶段：总是投出2个雷元素骰和2个风元素骰。
 * 我方触发扩散反应后：对敌方出战角色造成2点风元素伤害。（每回合1次）
 */
define support {
  id 303092 as StormgaleBlessingWindForce;
  cost DiceType.Anemo, 2;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Electro, 2);
    :e.fixDice(DiceType.Anemo, 2);
  };
  on dealReaction {
    when :( :e.relatedTo(DamageType.Anemo) );
    usage perRound, 1;
    :damage(DamageType.Anemo, 2, $.macros.oppActivePrioritized);
  };
};

/**
 * @id 331009
 * @name 元素幻变：雷风祝佑
 * @cost 2*Aligned
 * @description
 * 元素幻变：雷元素风元素
 * 投掷阶段：总是投出2个雷元素骰和2个风元素骰。
 * 我方触发扩散（雷）反应后：弃置此牌并从雷风祝佑·疾霆和雷风祝佑·罡风中挑选一项加入手牌。
 */
define support {
  id 331009 as ElementalTransfigurationStormgaleBlessing;
  since "v6.6.0";
  cost DiceType.Aligned, 2;
  undiscoverable;
  elementalBlessing DiceType.Electro, DiceType.Anemo;
  on roll {
    :e.fixDice(DiceType.Electro, 2);
    :e.fixDice(DiceType.Anemo, 2);
  };
  on dealReaction {
    when :( :e.type === Reaction.SwirlElectro );
    :selectAndCreateHandCard([
      StormgaleBlessingSwiftBolt,
      StormgaleBlessingWindForce,
    ]);
    :dispose();
  };
};

/**
 * @id 303101
 * @name 水风祝佑·水爆
 * @description
 * 投掷阶段：总是投出2个水元素骰和2个风元素骰。
 * 我方获得治疗时：对敌方出战角色造成2点风元素伤害。（每回合1次）
 */
define support {
  id 303101 as AquabreezeBlessingWaterburst;
  cost DiceType.Hydro, 2;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Hydro, 2);
    :e.fixDice(DiceType.Anemo, 2);
  };
  on healed {
    usage perRound, 1;
    :damage(DamageType.Anemo, 2, $.macros.oppActivePrioritized);
  };
};

/**
 * @id 303102
 * @name 水风祝佑·漩风
 * @description
 * 投掷阶段：总是投出2个水元素骰和2个风元素骰。
 * 我方触发扩散反应时：目标角色造成的伤害+1，治疗我方受伤最多的角色1点。（每回合2次）
 */
define support {
  id 303102 as AquabreezeBlessingVortex;
  cost DiceType.Anemo, 2;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Hydro, 2);
    :e.fixDice(DiceType.Anemo, 2);
  };
  on increaseDamage {
    when :( :e.isReactionRelatedTo(DamageType.Anemo) );
    usage perRound, 2;
    :e.increaseDamage(1);
    :heal(1, $.macros.myMostInjured);
  };
};

/**
 * @id 331010
 * @name 元素幻变：水风祝佑
 * @cost 2*Aligned
 * @description
 * 元素幻变：水元素风元素
 * 投掷阶段：总是投出2个水元素骰和2个风元素骰。
 * 我方触发扩散（水）反应后：弃置此牌并从水风祝佑·水爆和水风祝佑·漩风中挑选一项加入手牌。
 */
define support {
  id 331010 as ElementalTransfigurationAquabreezeBlessing;
  since "v6.7.0";
  cost DiceType.Aligned, 2;
  elementalBlessing DiceType.Hydro, DiceType.Anemo;
  on roll {
    :e.fixDice(DiceType.Hydro, 2);
    :e.fixDice(DiceType.Anemo, 2);
  };
  on dealReaction {
    when :( :e.type === Reaction.SwirlHydro );
    :selectAndCreateHandCard([
      AquabreezeBlessingWaterburst,
      AquabreezeBlessingVortex,
    ]);
    :dispose();
  };
};

/**
 * @id 303111
 * @name 雷草祝佑·碎霆
 * @description
 * 投掷阶段：总是投出2个雷元素骰和2个草元素骰。
 * 我方存在激化领域时：我方释放「元素爆发」少花费2个元素骰。（每回合1次）
 */
define support {
  id 303111 as ThunderbloomBlessingShatterbolt;
  cost DiceType.Electro, 1;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Electro, 2);
    :e.fixDice(DiceType.Dendro, 2);
  };
  on deductOmniDiceSkill {
    when :(
      :e.isSkillType("burst") &&
        :query($.my.combatStatus.def(CatalyzingField))
    );
    usage perRound, 1;
    :e.deductOmniCost(2);
  };
};

// 下面这个是七位数 id 因为 303112 已被占用

/**
 * @id 3003112
 * @name 雷草祝佑·锐核
 * @description
 * 投掷阶段：总是投出2个雷元素骰和2个草元素骰。
 * 我方存在激化领域时：我方释放「元素战技」少花费1个元素骰。（每回合2次）
 */
define support {
  id 3003112 as ThunderbloomBlessingShatteringThunder;
  cost DiceType.Dendro, 2;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Electro, 2);
    :e.fixDice(DiceType.Dendro, 2);
  };
  on deductOmniDiceSkill {
    when :(
      :e.isSkillType("elemental") &&
        :query($.my.combatStatus.def(CatalyzingField))
    );
    usage perRound, 2;
    :e.deductOmniCost(1);
  };
};

/**
 * @id 331011
 * @name 元素幻变：雷草祝佑
 * @cost 2*Aligned
 * @description
 * 元素幻变：雷元素草元素
 * 投掷阶段：总是投出2个雷元素骰和2个草元素骰。
 * 我方触发激化反应后：弃置此牌并从雷草祝佑·碎霆和雷草祝佑·锐核中挑选一项加入手牌。
 */
define support {
  id 331011 as ElementalTransfigurationThunderbloomBlessing;
  since "v6.7.0";
  cost DiceType.Aligned, 2;
  elementalBlessing DiceType.Electro, DiceType.Dendro;
  on roll {
    :e.fixDice(DiceType.Electro, 2);
    :e.fixDice(DiceType.Dendro, 2);
  };
  on dealReaction {
    when :( :e.type === Reaction.Quicken );
    :selectAndCreateHandCard([
      ThunderbloomBlessingShatterbolt,
      ThunderbloomBlessingShatteringThunder,
    ]);
    :dispose();
  };
};

/**
 * @id 303121
 * @name 超载祝佑·追燃
 * @description
 * 投掷阶段：总是投出2个雷元素骰和2个火元素骰。
 * 敌方累计切换角色3次后：下次我方行动前，我方抓1张牌，然后自动免费打出费用最高的1张手牌。
 */
define support {
  id 303121 as ThunderbombBlessinPyro;
  cost DiceType.Pyro, 1;
  undiscoverable;
  variable switchCount, 0;
  on roll {
    :e.fixDice(DiceType.Pyro, 2);
    :e.fixDice(DiceType.Electro, 2);
  };
  on switchActive {
    listenTo all;
    when :( !:e.switchInfo.to.isMine() );
    :variables.switchCount += 1;
  };
  on beforeAction {
    when :( :variables.switchCount >= 3 );
    :drawCards(1);
    const [target] = :maxCostHands(1);
    if (target) {
      :playCard(target, "random");
    }
    :variables.switchCount -= 3;
  };
};

/**
 * @id 303122
 * @name 超载祝佑·霆击
 * @description
 * 投掷阶段：总是投出2个雷元素骰和2个火元素骰。
 * 敌方每切换一次角色后：对敌方出战角色造成1点穿透伤害，然后本回合此牌造成的穿透伤害+1（最多2）。
 */
define support {
  id 303122 as ThunderbombBlessingElectro;
  cost DiceType.Electro, 2;
  undiscoverable;
  variable damageValue, 1 { range 2; };
  hint DamageType.Physical, ((st, self) => self.variables.damageValue);
  on roll {
    :e.fixDice(DiceType.Pyro, 2);
    :e.fixDice(DiceType.Electro, 2);
  };
  on switchActive {
    listenTo all;
    when :( !:e.switchInfo.to.isMine() );
    :damage(DamageType.Piercing, :variables.damageValue);
    :variables.damageValue += 1;
  };
  on roundEnd {
    :variables.damageValue = 1;
  };
};

/**
 * @id 331012
 * @name 元素幻变：超载祝佑
 * @cost 2*Aligned
 * @description
 * 元素幻变：雷元素火元素
 * 投掷阶段：总是投出2个雷元素骰和2个火元素骰。
 * 我方触发超载反应后：弃置此牌并从超载祝佑·追燃和超载祝佑·霆击中挑选一项加入手牌。
 */
define support {
  id 331012 as ElementalTransfigurationOverloadBlessing;
  since "v7.1.0";
  cost DiceType.Aligned, 2;
  elementalBlessing DiceType.Pyro, DiceType.Electro;
  on roll {
    :e.fixDice(DiceType.Pyro, 2);
    :e.fixDice(DiceType.Electro, 2);
  };
  on dealReaction {
    when :( :e.type === Reaction.Overloaded );
    :selectAndCreateHandCard([
      ThunderbombBlessinPyro,
      ThunderbombBlessingElectro,
    ]);
    :dispose();
  };
};

/**
 * @id 303131
 * @name 燃烧祝佑·极限火势
 * @cost 1*Pyro
 * @description
 * 投掷阶段：总是投出2个火元素骰和2个草元素骰。
 * 我方触发燃烧反应后：我方燃烧烈焰的可用次数+1。
 * 我方打出当前元素骰费用为0的卡牌后：立刻触发我方燃烧烈焰的「结束阶段」效果。（每回合2次）
 */
define support {
  id 303131 as BurningBlessingMaximalFerocity;
  since "v7.2.0";
  cost DiceType.Pyro, 1;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Pyro, 2);
    :e.fixDice(DiceType.Dendro, 2);
  };
  on dealReaction {
    when :( :e.type === Reaction.Burning );
    :query($.my.summon.def(BurningFlame))?.addVariable("usage", 1);
  };
  on playCard {
    when :( :e.card.diceCost() === 0 );
    usage perRound, 2;
    const burningFlame = :query($.my.summon.def(BurningFlame));
    if (burningFlame) {
      :triggerEndPhaseSkill(burningFlame);
    }
  };
};

/**
 * @id 3003132
 * @name 燃烧祝佑·极限协奏
 * @cost 1*Dendro
 * @description
 * 投掷阶段：总是投出2个火元素骰和2个草元素骰。
 * 我方打出当前元素骰费用不低于2的牌后：此牌累积1点计数（最多累计3点）。
 * 此牌每有1点计数，我方燃烧烈焰造成的伤害+1。
 */
define support {
  id 3003132 as BurningBlessingSupremeSymphony;
  since "v7.2.0";
  cost DiceType.Dendro, 1;
  undiscoverable;
  variable count, 0 { range 3; };
  on roll {
    :e.fixDice(DiceType.Pyro, 2);
    :e.fixDice(DiceType.Dendro, 2);
  };
  on playCard {
    when :( :e.card.diceCost() >= 2 );
    :variables.count += 1;
  };
  on increaseDamage {
    when :( :e.source.definition.id === BurningFlame );
    :e.increaseDamage(:variables.count);
  };
};

/**
 * @id 331013
 * @name 元素幻变：燃烧祝佑
 * @cost 2*Aligned
 * @description
 * 元素幻变：火元素草元素
 * 投掷阶段：总是投出2个火元素骰和2个草元素骰。
 * 我方触发燃烧反应后：弃置此牌并从燃烧祝佑·极限火势和燃烧祝佑·极限协奏中挑选一项加入手牌。
 */
define support {
  id 331013 as ElementalTransfigurationBurningBlessing;
  since "v7.2.0";
  undiscoverable;
  cost DiceType.Aligned, 2;
  elementalBlessing DiceType.Pyro, DiceType.Dendro;
  on roll {
    :e.fixDice(DiceType.Pyro, 2);
    :e.fixDice(DiceType.Dendro, 2);
  };
  on dealReaction {
    when :( :e.type === Reaction.Burning );
    :selectAndCreateHandCard([
      BurningBlessingMaximalFerocity,
      BurningBlessingSupremeSymphony,
    ]);
    :dispose();
  };
};

/**
 * @id 331014
 * @name 元素幻变：冻结祝佑
 * @cost 2*Aligned
 * @description
 * 元素幻变：水元素冰元素
 * 投掷阶段：总是投出2个水元素骰和2个冰元素骰。
 * 我方触发冻结反应后：弃置此牌并从冻结祝佑·寒水和冻结祝佑·冰裂中挑选一项加入手牌。
 */
define support {
  id 331014 as ElementalTransfigurationFrozenBlessing;
  since "v7.3.0";
  cost DiceType.Aligned, 2;
  undiscoverable;
  elementalBlessing DiceType.Hydro, DiceType.Cryo;
  on roll {
    :e.fixDice(DiceType.Hydro, 2);
    :e.fixDice(DiceType.Cryo, 2);
  };
  on dealReaction {
    when :( :e.type === Reaction.Frozen );
    :selectAndCreateHandCard([
      FrozenBlessingColdWater,
      FrozenBlessingIceShatter,
    ]);
    :dispose();
  };
};

define extension {
  idHint 303141 as FrozenBlessingColdWaterPlayCardCountExtension;
  schema ({ count: "pair<number>" });
  initialState ({ count: [0, 0] });
  description "双方本回合内打出的行动牌数量";
  mutateWhen onRoundEnd, ((c) => (c.count = [0, 0]));
  mutateWhen onPlayCard, ((c, e) => c.count[e.who]++);
};

/**
 * @id 303141
 * @name 冻结祝佑·寒水
 * @description
 * 投掷阶段：总是投出2个水元素骰和2个冰元素骰。
 * 我方触发冻结反应后：赋予敌方当前元素骰费用最低的2张手牌费用增加和不可调和。
 * 结束阶段：对敌方出战角色附着冰元素。如果敌方本回合内打出的行动牌小于2张，则治疗我方受伤最多的角色2点。
 */
define support {
  id 303141 as FrozenBlessingColdWater;
  since "v7.3.0";
  cost DiceType.Hydro, 1;
  undiscoverable;
  associateExtension FrozenBlessingColdWaterPlayCardCountExtension;
  on roll {
    :e.fixDice(DiceType.Hydro, 2);
    :e.fixDice(DiceType.Cryo, 2);
  };
  on dealReaction {
    when :( :e.type === Reaction.Frozen );
    const targets = :queryAll($.opp.hand.orderBy($.keys.diceCost).limit(2));
    for (const card of targets) {
      :attachCostIncrease(card);
      :attach(NoTuningAllowed, card);
    }
  };
  on endPhase {
    :apply(DamageType.Cryo, $.opp.active);
    if (:getExtensionState().count[flip(:self.who)] < 2) {
      :heal(2, $.macros.myMostInjured);
    }
  };
};

/**
 * @id 303142
 * @name 冻结祝佑·冰裂
 * @description
 * 投掷阶段：总是投出2个水元素骰和2个冰元素骰。
 * 我方造成的物理伤害+1。
 * 结束阶段：对敌方被冻结的角色造成0点物理伤害。
 */
define support {
  id 303142 as FrozenBlessingIceShatter;
  since "v7.3.0";
  cost DiceType.Cryo, 1;
  undiscoverable;
  on roll {
    :e.fixDice(DiceType.Hydro, 2);
    :e.fixDice(DiceType.Cryo, 2);
  };
  on increaseDamage {
    when :( :e.type === DamageType.Physical );
    :e.increaseDamage(1);
  };
  on endPhase {
    :damage(
      DamageType.Physical,
      0,
      $.opp.character.has($.typeStatus.def(Frozen)),
    );
  };
};

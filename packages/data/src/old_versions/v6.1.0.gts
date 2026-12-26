import { $, DamageType, DiceType } from "@gi-tcg/core/data";
import { DisposedSupportAndSummonsCountExtension } from "../cards/event/other.gts";
import {
  Itzpapa,
  NightsoulsBlessing as CitlaliNightsoulsBlessing,
  OpalShield,
} from "../characters/cryo/citlali.gts";
import {
  CaloricBalancingPlan01,
  KineticEnergyScale,
  NightsoulsBlessing as IansanNightsoulsBlessing,
  TeachingsOfTheCollectiveOfPlenty,
  ThunderboltRush,
  WeightedSpike,
} from "../characters/electro/iansan.gts";
import {
  ArkheSeatsSacredAndSecular,
  LetThePeopleRejoice,
  SalonSolitaireOusia,
  SalonSolitairePneuma,
  Skill12114,
  SoloistsSolicitation,
  SoloistsSolicitationOusia,
} from "../characters/hydro/furina.gts";
import { Arlecchino } from "../characters/pyro/arlecchino.gts";
import { BondOfLife } from "../commons.gts";
import { SingYourHeartOutInEffect } from "../cards/event/food.gts";

/**
 * @id 11142
 * @name 霜昼黑星
 * @description
 * 造成2点冰元素伤害。
 * 自身进入夜魂加持，并获得1点「夜魂值」；生成1点白曜护盾和伊兹帕帕。（角色进入夜魂加持后不可使用此技能）
 */
define skill {
  id 11142 as private DawnfrostDarkstar;
  until "v6.1.0";
  skillType elemental;
  cost DiceType.Cryo, 3;
  filter :( !:self.hasStatus(CitlaliNightsoulsBlessing) );
  :damage(DamageType.Cryo, 2);
  :gainNightsoul(:self, 1);
  :combatStatus(OpalShield);
  :combatStatus(Itzpapa);
};

/**
 * @id 1211
 * @name 芙宁娜
 * @description
 * 永世领唱，无尽圆舞。
 */
define character {
  id 1211 as private FurinaPneuma;
  until "v6.1.0";
  tags hydro, sword, fontaine, pneuma;
  health 10;
  energy 2;
  skills SoloistsSolicitation,
    SalonSolitairePneuma,
    LetThePeopleRejoice,
    Skill12114,
    ArkheSeatsSacredAndSecular;
};

/**
 * @id 1212
 * @name 芙宁娜
 * @description
 *
 */
define character {
  id 1212 as private FurinaOusia;
  until "v6.1.0";
  tags hydro, sword, fontaine, ousia;
  health 10;
  energy 2;
  skills SoloistsSolicitationOusia,
    SalonSolitaireOusia,
    LetThePeopleRejoice,
    Skill12114,
    ArkheSeatsSacredAndSecular;
};

/**
 * @id 113141
 * @name 血偿勒令
 * @description
 * 我方角色受到伤害后：我方受到伤害的角色和敌方阿蕾奇诺均附属1层生命之契。
 * 可用次数：5
 */
define combatStatus {
  id 113141 as private BlooddebtDirective;
  until "v6.1.0";
  on damaged {
    usage 5;
    if (:e.target.variables.alive) {
      :characterStatus(BondOfLife, :e.target);
    }
    :characterStatus(BondOfLife, $.opp.character.def(Arlecchino));
  };
};

/**
 * @id 14143
 * @name 力的三原理
 * @description
 * 造成3点雷元素伤害，自身进入夜魂加持，获得1点「夜魂值」，生成动能标示。
 */
define skill {
  id 14143 as private TheThreePrinciplesOfPower;
  until "v6.1.0";
  skillType burst;
  cost DiceType.Electro, 3;
  cost DiceType.Energy, 2;
  :damage(DamageType.Electro, 3);
  :gainNightsoul(:self, 1);
  if (:self.hasEquipment(TeachingsOfTheCollectiveOfPlenty)) {
    :combatStatus(KineticEnergyScale, "my", {
      overrideVariables: { usage: 3 },
    });
  } else {
    :combatStatus(KineticEnergyScale);
  }
};

/**
 * @id 1414
 * @name 伊安珊
 * @description
 * 早睡早起，低糖低盐。
 */
define character {
  id 1414 as private Iansan;
  until "v6.1.0";
  tags electro, pole, natlan;
  health 12;
  energy 2;
  skills WeightedSpike,
    ThunderboltRush,
    TheThreePrinciplesOfPower,
    CaloricBalancingPlan01;
  associateNightsoul IansanNightsoulsBlessing;
};

/**
 * @id 14155
 * @name 闪烈降临·大火山崩落
 * @description
 * 造成2点雷元素伤害，此技能视为下落攻击。
 */
define skill {
  id 14155 as private GuardianVentVolcanoKablam;
  until "v6.1.0";
  skillType burst;
  prepared;
  forcePlunging;
  :damage(DamageType.Electro, 2);
};

/**
 * @id 333027
 * @name 纵声欢唱
 * @description
 * 所有我方角色获得饱腹，抓3张牌，下2次切换角色少花费1个元素骰。
 * （每回合每个角色最多食用1次「料理」）
 */
define eventCard {
  id 333027 as private SingYourHeartOut;
  until "v6.1.0";
  cost DiceType.Void, 3;
  food combat {
    satiatedFilter "allNot";
  };
  :drawCards(3);
  :combatStatus(SingYourHeartOutInEffect);
};

/**
 * @id 303245
 * @name 「邪龙」
 * @description
 * 结束阶段：造成1点穿透伤害。
 * 可用次数：1
 */
define summon {
  id 303245 as private FellDragon;
  until "v6.1.0";
  variable effect, 1 {
    range 6;
    forceOverwrite;
  };
  hint DamageType.Physical, ((c, e) => e.variables.effect);
  on endPhase {
    usage 1 { range 6; };
    :damage(DamageType.Piercing, :variables.effect);
  };
};

/**
 * @id 332051
 * @name 「邪龙」的苏醒
 * 召唤「邪龙」。
 * 本场对局中，我方支援区每弃置1张卡牌，则「邪龙」可用次数+1；我方召唤区每弃置1张卡牌，则「邪龙」效果量+1。（可叠加，最多叠加到5）
 * （「邪龙」：结束阶段：造成1点穿透伤害。
 * 可用次数：1）
 * 【此卡含描述变量】
 */
define eventCard {
  id 332051 as private FellDragonsAwakening;
  until "v6.1.0";
  cost DiceType.Aligned, 2;
  associateExtension DisposedSupportAndSummonsCountExtension;
  variable supports, 0 { range 5; };
  variable summons, 0 { range 5; };
  replaceDescription "[GCG_TOKEN_COUNTER]",
    ((c, self) => self.variables.supports);
  replaceDescription "[GCG_TOKEN_COUNTER_2]",
    ((c, self) => self.variables.summons);
  // 两项计数独立锁定，换手时只有未满的计数跟随新持有者
  on selfHandCardInserted {
    const ext = :getExtensionState();
    if (:variables.supports < 5) {
      :variables.supports = ext.disposedSupportCount[:self.who];
    }
    if (:variables.summons < 5) {
      :variables.summons = ext.disposedSummonsCount[:self.who];
    }
  };
  on entityDispose {
    when :( :e.entity.definition.type === "support" );
    :variables.supports += 1;
  };
  on entityDispose {
    when :( :e.entity.definition.type === "summon" );
    :variables.summons += 1;
  };
  :summon(FellDragon, "my", {
    overrideVariables: {
      usage: 1 + :variables.supports,
      effect: 1 + :variables.summons,
    },
  });
};

/**
 * @id 331202
 * @name 元素共鸣：愈疗之水
 * @cost 1*Hydro
 * @description
 * 治疗我方出战角色2点。然后，治疗所有我方后台角色1点。
 * （牌组包含至少2个水元素角色，才能加入牌组）
 */
define eventCard {
  id 331202 as private ElementalResonanceSoothingWater;
  until "v6.1.0";
  cost DiceType.Hydro, 1;
  tags resonance;
  filter :( :query($.my.character.var("health", "<", "maxHealth")) );
  :heal(2, $.my.active);
  :heal(1, $.my.standby);
};

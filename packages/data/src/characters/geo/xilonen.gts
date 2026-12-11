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

import { $, DamageType, DiceType } from "@gi-tcg/core/data";

/**
 * @id 116111
 * @name 夜魂加持
 * @description
 * 所附属角色可累积「夜魂值」。（最多累积到2点）
 */
define status {
  id 116111 as NightsoulsBlessing;
  since "v5.6.0";
  nightsoulsBlessing 2;
};

/**
 * @id 216113
 * @name 受到的岩元素伤害增加
 * @description
 * 我方受到的岩元素伤害增加1点。
 * 持续回合：1
 */
define combatStatus {
  id 216113 as GeoDMGBonus;
  duration 1;
  on increaseDamaged {
    when :( :e.type === DamageType.Geo );
    :e.increaseDamage(1);
  };
};

/**
 * @id 216114
 * @name 受到的水元素伤害增加
 * @description
 * 我方受到的水元素伤害增加1点。
 * 持续回合：1
 */
define combatStatus {
  id 216114 as HydroDMGBonus;
  duration 1;
  on increaseDamaged {
    when :( :e.type === DamageType.Hydro );
    :e.increaseDamage(1);
  };
};

/**
 * @id 216115
 * @name 受到的火元素伤害增加
 * @description
 * 我方受到的火元素伤害增加1点。
 * 持续回合：1
 */
define combatStatus {
  id 216115 as PyroDMGBonus;
  duration 1;
  on increaseDamaged {
    when :( :e.type === DamageType.Pyro );
    :e.increaseDamage(1);
  };
};

/**
 * @id 216116
 * @name 受到的冰元素伤害增加
 * @description
 * 我方受到的冰元素伤害增加1点。
 * 持续回合：1
 */
define combatStatus {
  id 216116 as CryoDMGBonus;
  duration 1;
  on increaseDamaged {
    when :( :e.type === DamageType.Cryo );
    :e.increaseDamage(1);
  };
};

/**
 * @id 216117
 * @name 受到的雷元素伤害增加
 * @description
 * 我方受到的雷元素伤害增加1点。
 * 持续回合：1
 */
define combatStatus {
  id 216117 as ElectroDMGBonus;
  duration 1;
  on increaseDamaged {
    when :( :e.type === DamageType.Electro );
    :e.increaseDamage(1);
  };
};

/**
 * @id 116113
 * @name 「源音采样」·岩
 * @description
 * 回合开始时：如果所附属角色拥有2点「夜魂值」，则在敌方场上生成受到的岩元素伤害增加。激活全部「源音采样」后，消耗2点「夜魂值」。
 */
define status {
  id 116113 as SourceSampleGeo;
  since "v5.6.0";
  noDefaultDispose;
  variable layer, 1;
};

/**
 * @id 116114
 * @name 「源音采样」·水
 * @description
 * 回合开始时：如果所附属角色拥有2点「夜魂值」，则在敌方场上生成受到的水元素伤害增加。激活全部「源音采样」后，消耗2点「夜魂值」。
 */
define status {
  id 116114 as SourceSampleHydro;
  since "v5.6.0";
  noDefaultDispose;
  variable layer, 1;
};

/**
 * @id 116115
 * @name 「源音采样」·火
 * @description
 * 回合开始时：如果所附属角色拥有2点「夜魂值」，则在敌方场上生成受到的火元素伤害增加。激活全部「源音采样」后，消耗2点「夜魂值」。
 */
define status {
  id 116115 as SourceSamplePyro;
  since "v5.6.0";
  noDefaultDispose;
  variable layer, 1;
};

/**
 * @id 116116
 * @name 「源音采样」·冰
 * @description
 * 回合开始时：如果所附属角色拥有2点「夜魂值」，则在敌方场上生成受到的冰元素伤害增加。激活全部「源音采样」后，消耗2点「夜魂值」。
 */
define status {
  id 116116 as SourceSampleCryo;
  since "v5.6.0";
  noDefaultDispose;
  variable layer, 1;
};

/**
 * @id 116117
 * @name 「源音采样」·雷
 * @description
 * 回合开始时：如果所附属角色拥有2点「夜魂值」，则在敌方场上生成受到的雷元素伤害增加。激活全部「源音采样」后，消耗2点「夜魂值」。
 */
define status {
  id 116117 as SourceSampleElectro;
  since "v5.6.0";
  noDefaultDispose;
  variable layer, 1;
};

/**
 * @id 116112
 * @name 刃轮装束
 * @cost
 * @description
 * 所附属角色造成的物理伤害变为岩元素伤害。
 * 特技：高速腾跃
 * 所附属角色「夜魂值」为0时，弃置此牌；此牌被弃置时，所附属角色结束夜魂加持。
 * [1161121: 高速腾跃] (2*Void) 附属角色消耗1点「夜魂值」，抓3张牌。
 * [1161122: ] ()
 * [1161123: ] ()
 * [1161124: ] ()
 */
define card {
  id 116112 as CombatBladingGear;
  since "v5.6.0";
  technique {
    nightsoul;
    on modifySkillDamageType {
      when :( :e.type === DamageType.Physical );
      :e.changeDamageType(DamageType.Geo);
    };
    skill {
      id 1161121 as HighspeedLeap;
      cost DiceType.Void, 2;
      :consumeNightsoul(:self.master);
      :drawCards(3);
    };
  };
};

/**
 * @id 16111
 * @name 锐锋攫猎
 * @cost 1*Geo, 2*Void
 * @description
 * 造成2点物理伤害。若自身附属夜魂加持，则恢复1点「夜魂值」。
 */
define skill {
  id 16111 as EhecatlsRoar;
  skillType normal;
  cost DiceType.Geo, 1;
  cost DiceType.Void, 2;
  :damage(DamageType.Physical, 2);
  if (:self.hasStatus(NightsoulsBlessing)) {
    :characterStatus(NightsoulsBlessing, :self, {
      overrideVariables: {
        nightsoul: 1,
      },
    });
  }
};

/**
 * @id 16112
 * @name 音火锻淬
 * @cost 2*Geo
 * @description
 * 本角色附属刃轮装束，进入夜魂加持并获得1点「夜魂值」。（角色进入夜魂加持后不可使用此技能）
 * （附属刃轮装束的角色可以使用特技：高速腾跃）
 */
define skill {
  id 16112 as YohualsScratch;
  skillType elemental;
  cost DiceType.Geo, 2;
  filter :( !:self.hasStatus(NightsoulsBlessing) );
  :equip(CombatBladingGear);
  :gainNightsoul(:self, 1);
};

/**
 * @id 16113
 * @name 豹烈律动！
 * @cost 3*Geo, 2*Energy
 * @description
 * 造成2点岩元素伤害，抓1张牌，并且治疗我方受伤最多的角色1点。每层「源音采样」·岩额外抓1张牌，每层其他属性的「源音采样」额外治疗1点。
 */
define skill {
  id 16113 as OcelotlicuePoint;
  skillType burst;
  cost DiceType.Geo, 3;
  cost DiceType.Energy, 2;
  :damage(DamageType.Geo, 2);
  let healCount = 1;
  let drawCount = 1;
  for (const [type, def] of Object.entries(sampleMap)) {
    const st = :query($.my.typeStatus.def(def));
    if (st) {
      if (def === SourceSampleGeo) {
        drawCount += st.variables.layer;
      } else {
        healCount += st.variables.layer;
      }
    }
  }
  :heal(healCount, $.macros.myMostInjured);
  :drawCards(drawCount);
};

const sampleMap = {
  [DiceType.Geo]: SourceSampleGeo,
  [DiceType.Hydro]: SourceSampleHydro,
  [DiceType.Pyro]: SourceSamplePyro,
  [DiceType.Cryo]: SourceSampleCryo,
  [DiceType.Electro]: SourceSampleElectro,
} as const;

const dmgBonusMap = {
  [DiceType.Geo]: GeoDMGBonus,
  [DiceType.Hydro]: HydroDMGBonus,
  [DiceType.Pyro]: PyroDMGBonus,
  [DiceType.Cryo]: CryoDMGBonus,
  [DiceType.Electro]: ElectroDMGBonus,
} as const;

type SampleType = keyof typeof sampleMap;

/**
 * @id 16114
 * @name 「源音采样」
 * @cost
 * @description
 * 【被动】战斗开始时，初始生成3层「源音采样」·岩，若我方存在火、水、冰、雷的角色，则将1层「源音采样」·岩转化为对应元素的「源音采样」。
 */
define skill {
  id 16114 as SourceSample;
  skillType passive {
    on selfActivated {
      usage 1 { name "activatedUsage"; };
      const sampleCount = Object.fromEntries(
        Object.keys(sampleMap).map((k) => [k, 0]),
      ) as Record<SampleType, number>;
      sampleCount[DiceType.Geo] = 3;
      const elements = new Set(
        :queryAll($.my.character.includesDefeated).map((ch) => ch.element()),
      );
      for (const e of elements) {
        if (e !== DiceType.Geo && e in sampleCount) {
          sampleCount[e as SampleType]++;
          sampleCount[DiceType.Geo]--;
        }
      }
      for (const [element, layer] of Object.entries(sampleCount)) {
        if (layer > 0) {
          :characterStatus(sampleMap[Number(element) as SampleType], :self, {
            overrideVariables: { layer },
          });
        }
      }
    };
    on actionPhase {
      const nightsoul = :self.hasStatus(NightsoulsBlessing);
      if (nightsoul && nightsoul.variables.nightsoul >= 2) {
        for (const [type, def] of Object.entries(sampleMap)) {
          if (:query($.my.typeStatus.def(def))) {
            :combatStatus(dmgBonusMap[Number(type) as SampleType], "opp");
          }
        }
        :consumeNightsoul(:self, 2);
      }
    };
  };
};

/**
 * @id 1611
 * @name 希诺宁
 * @hp 12
 * @energy 2
 * @description
 * 嵴锋荡响，铄石显金
 */
define character {
  id 1611 as Xilonen;
  since "v5.6.0";
  tags geo, sword, natlan;
  health 12;
  energy 2;
  skills EhecatlsRoar, YohualsScratch, OcelotlicuePoint, SourceSample;
  associateNightsoul NightsoulsBlessing;
};

/**
 * @id 216111
 * @name 丛山锻火驰行
 * @cost 2*Geo
 * @description
 * 战斗行动：我方出战角色为希诺宁时，装备此牌。
 * 希诺宁装备此牌后，立刻使用一次音火锻淬。
 * 装备有此牌的希诺宁在场时：切换至希诺宁或由希诺宁切换至其他角色时，若目标处于夜魂加持状态，则回复1点「夜魂值」。（每回合2次）
 * （牌组中包含希诺宁，才能加入牌组）
 */
define card {
  id 216111 as TourOfTepeilhuitl;
  since "v5.6.0";
  cost DiceType.Geo, 2;
  filter :{
    const ch = :query($.my.character.def(Xilonen));
    return ch && !ch.hasNightsoulsBlessing();
  };
  talent Xilonen {
    on staged {
      :useSkill(YohualsScratch);
    };
    on switchActive {
      when :( :e.switchInfo.to.hasNightsoulsBlessing() );
      usage perRound, 2;
      :gainNightsoul(:e.switchInfo.to, 1);
    };
  };
};

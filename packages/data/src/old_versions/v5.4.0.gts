import { $, DamageType, DiceType } from "@gi-tcg/core/data";
import {
  DandelionBreeze,
  FavoniusBladework,
  GaleBlade,
} from "../characters/anemo/jean.gts";
import {
  DivineMarksmanship,
  SkywardSonnet,
  WindsGrandOde,
} from "../characters/anemo/venti.gts";
import {
  CelestialShower,
  FrostflakeArrow,
  LiutianArchery,
  TrailOfTheQilin,
} from "../characters/cryo/ganyu.gts";
import {
  Breastplate,
  FavoniusBladeworkMaid,
  SweepingTime,
} from "../characters/geo/noelle.gts";
import {
  DominusLapidis,
  DominusLapidisStrikingStone,
  PlanetBefall,
  RainOfStone,
} from "../characters/geo/zhongli.gts";
import {
  KuragesOath,
  NereidsAscension,
  TheShapeOfWater,
} from "../characters/hydro/sangonomiya_kokomi.gts";
import {
  DetailedDiagnosisThoroughTreatment01,
  DetailedDiagnosisThoroughTreatment02,
  DetailedDiagnosisThoroughTreatment03,
  MedicalInterventionOfPureIntention,
  ReboundHydrotherapy,
  SuperSaturatedSyringing,
  TargetedTreatment,
} from "../characters/hydro/sigewinne.gts";
import {
  GuideToAfterlife,
  SecretSpearOfWangsheng,
  SpiritSoother,
} from "../characters/pyro/hu_tao.gts";

/**
 * @id 331402
 * @name 元素共鸣：强能之雷
 * @description
 * 我方一名充能未满的角色获得1点充能。（出战角色优先）
 * （牌组包含至少2个雷元素角色，才能加入牌组）
 */
define eventCard {
  id 331402 as private ElementalResonanceHighVoltage;
  until "v5.4.0";
  cost DiceType.Electro, 1;
  tags resonance;
  filter :( :query($.my.character.var("energy", "<", "maxEnergy")) );
  :gainEnergy(1, $.my.character.var("energy", "<", "maxEnergy").limit(1));
};

/**
 * @id 331502
 * @name 元素共鸣：迅捷之风
 * @description
 * 切换到目标角色，并生成1点万能元素。
 * （牌组包含至少2个风元素角色，才能加入牌组）
 */
define eventCard {
  id 331502 as private ElementalResonanceImpetuousWinds;
  until "v5.4.0";
  cost DiceType.Anemo, 1;
  tags resonance;
  addTarget $.my.character;
  :switchActive(:e.targets[0]);
  :generateDice(DiceType.Omni, 1);
};

/**
 * @id 303162
 * @name 元素共鸣：坚定之岩（生效中）
 * @description
 * 本回合中，我方角色下一次造成岩元素伤害后：如果我方存在提供「护盾」的出战状态，则为一个此类出战状态补充3点「护盾」。
 */
define combatStatus {
  id 303162 as ElementalResonanceEnduringRockInEffect;
  until "v5.4.0";
  oneDuration;
  once useSkill {
    when :(
      :hasPhaseDamage("opp", (e) => e.types.includes(DamageType.Geo)) &&
        :query($.my.combatStatus.tag("shield"))
    );
    :query($.my.combatStatus.tag("shield"))?.addVariable("shield", 3);
  };
};

/**
 * @id 331602
 * @name 元素共鸣：坚定之岩
 * @description
 * 本回合中，我方角色下一次造成岩元素伤害后：如果我方存在提供「护盾」的出战状态，则为一个此类出战状态补充3点「护盾」。
 * （牌组包含至少2个岩元素角色，才能加入牌组）
 */
define eventCard {
  id 331602 as private ElementalResonanceEnduringRock;
  until "v5.4.0";
  cost DiceType.Geo, 1;
  tags resonance;
  :combatStatus(ElementalResonanceEnduringRockInEffect);
};

/**
 * @id 303172
 * @name 元素共鸣：蔓生之草（生效中）
 * @description
 * 本回合中，我方下一次引发元素反应时，造成的伤害+2。
 */
define combatStatus {
  id 303172 as private ElementalResonanceSprawlingGreeneryInEffect;
  // 由于 v5.5.0 删去生效中状态，手动将其标记为“主”版本
  since "v3.3.0";
  oneDuration;
  once increaseDamage {
    when :( :e.getReaction() );
    :e.increaseDamage(2);
  };
};

/**
 * @id 331702
 * @name 元素共鸣：蔓生之草
 * @description
 * 本回合中，我方下一次引发元素反应时，造成的伤害+2。
 * 使我方场上的燃烧烈焰、草原核和激化领域「可用次数」+1。
 * （牌组包含至少2个草元素角色，才能加入牌组）
 */
define eventCard {
  id 331702 as private ElementalResonanceSprawlingGreenery;
  until "v5.4.0";
  cost DiceType.Dendro, 1;
  tags resonance;
  :query($.my.summon.def(115 as number))?.addVariable("usage", 1);
  :query($.my.combatStatus.def(116 as number))?.addVariable("usage", 1);
  :query($.my.combatStatus.def(117 as number))?.addVariable("usage", 1);
  :combatStatus(ElementalResonanceSprawlingGreeneryInEffect);
};

// 以下为 10血->12血

define character {
  id 1502 as private Jean;
  until "v5.4.0";
  tags anemo, sword, mondstadt;
  health 10;
  energy 2;
  skills FavoniusBladework, GaleBlade, DandelionBreeze;
};

define character {
  id 1503 as private Venti;
  until "v5.4.0";
  tags anemo, bow, mondstadt;
  health 10;
  energy 2;
  skills DivineMarksmanship, SkywardSonnet, WindsGrandOde;
};

define character {
  id 1101 as private Ganyu;
  until "v5.4.0";
  tags cryo, bow, liyue;
  health 10;
  energy 3;
  skills LiutianArchery, TrailOfTheQilin, FrostflakeArrow, CelestialShower;
};

define character {
  id 1602 as private Noelle;
  until "v5.4.0";
  tags geo, claymore, mondstadt;
  health 10;
  energy 2;
  skills FavoniusBladeworkMaid, Breastplate, SweepingTime;
};

define character {
  id 1603 as private Zhongli;
  until "v5.4.0";
  tags geo, pole, liyue;
  health 10;
  energy 3;
  skills RainOfStone, DominusLapidis, DominusLapidisStrikingStone, PlanetBefall;
};

define character {
  id 1205 as private SangonomiyaKokomi;
  until "v5.4.0";
  tags hydro, catalyst, inazuma;
  health 10;
  energy 2;
  skills TheShapeOfWater, KuragesOath, NereidsAscension;
};

define character {
  id 1213 as private Sigewinne;
  until "v5.4.0";
  tags hydro, bow, fontaine, pneuma;
  health 10;
  energy 2;
  skills TargetedTreatment,
    ReboundHydrotherapy,
    SuperSaturatedSyringing,
    DetailedDiagnosisThoroughTreatment01,
    MedicalInterventionOfPureIntention,
    DetailedDiagnosisThoroughTreatment02,
    DetailedDiagnosisThoroughTreatment03;
};

define character {
  id 1307 as private HuTao;
  until "v5.4.0";
  tags pyro, pole, liyue;
  health 10;
  energy 3;
  skills SecretSpearOfWangsheng, GuideToAfterlife, SpiritSoother;
};

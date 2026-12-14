import { $, DamageType, DiceType, Reaction, flip } from "@gi-tcg/core/data";
import { CostReduction, NoTuningAllowed } from "../commons.gts";
import {
  Demonbane,
  ChonghuasLayeredFrost,
  CloudpartingStar,
} from "../characters/cryo/chongyun.gts";
import {
  KamisatoArtKabuki,
  KamisatoArtHyouka,
  KamisatoArtSoumetsu,
  KamisatoArtSenho01,
  KamisatoArtSenho02,
} from "../characters/cryo/kamisato_ayaka.gts";
import {
  FavoniusBladeworkEdel,
  GlacialIllumination,
  LightfallSword,
} from "../characters/cryo/eula.gts";
import {
  FlowingEddies,
  PressurizedFloe,
  ShadowhuntersAmbush,
} from "../characters/cryo/freminet.gts";
import {
  SpearOfTheChurch,
  RavagingConfession,
  RitesOfTermination,
} from "../characters/cryo/rosaria.gts";
import {
  SpearOfFavoniusArrowsPassage,
  StarfrostSwirl,
  SkyfeatherSong,
  ReconnaissanceExperience,
} from "../characters/cryo/mika.gts";
import {
  GuhuaStyle,
  FatalRainscreen,
  Raincutter,
} from "../characters/hydro/xingqiu.gts";
import {
  RippleOfFate,
  MirrorReflectionOfDoom,
  StellarisPhantasm,
  IllusoryTorrent,
} from "../characters/hydro/mona.gts";
import {
  FavoniusBladeworkRitual,
  ImmersiveOrdinance,
  RadiantPsalter,
} from "../characters/hydro/dahlia.gts";
import { LunarReactionExtension } from "../characters/hydro/columbina.gts";
import {
  DoughFu,
  GuobaAttack,
  Pyronado,
} from "../characters/pyro/xiangling.gts";
import {
  SandstormAssault,
  MoltenInferno,
  LeonineBite,
  IncinerationDrive,
  FierySanctumRedmanesBlood,
} from "../characters/pyro/dehya.gts";
import {
  BlackPheasantStridesOnWater,
  SwallowwispPinionDance,
  LustrousMoonrise,
} from "../characters/anemo/lan_yan.gts";
import {
  PureHeartPureDreams,
  AisaUtamakuraPilgrimage,
  AnrakuSecretSpringTherapy,
} from "../characters/anemo/yumemizuki_mizuki.gts";
import {
  FavoniusBladeworkDancingRadiance,
  LieFengJiangZhui,
  NorthwindAvatar,
  FourWindsAscension,
  AzureDevour,
} from "../characters/anemo/varka.gts";
import { ForbiddenKnowledge } from "../cards/event/other.gts";

/**
 * @id 1104
 * @name 重云
 * @hp 10
 * @energy 3
 * @description
 * 「夏天啊，你还是悄悄过去吧…」
 */
define character {
  id 1104 as private Chongyun;
  until "v7.2.0";
  tags cryo, claymore, liyue;
  health 10;
  energy 3;
  skills Demonbane, ChonghuasLayeredFrost, CloudpartingStar;
};

/**
 * @id 1105
 * @name 神里绫华
 * @hp 10
 * @energy 3
 * @description
 * 如霜凝华，如鹭在庭。
 */
define character {
  id 1105 as private KamisatoAyaka;
  until "v7.2.0";
  tags cryo, sword, inazuma;
  health 10;
  energy 3;
  skills KamisatoArtKabuki,
    KamisatoArtHyouka,
    KamisatoArtSoumetsu,
    KamisatoArtSenho01,
    KamisatoArtSenho02;
};

/**
 * @id 1106
 * @name 优菈
 * @hp 10
 * @energy 2
 * @description
 * 这只是一场游戏，无论是取胜或落败，你都不会因此被添上罪状。
 */
define character {
  id 1106 as private Eula;
  until "v7.2.0";
  tags cryo, claymore, mondstadt;
  health 10;
  energy 2;
  skills FavoniusBladeworkEdel, IcetideVortex, GlacialIllumination;
};

/**
 * @id 11062
 * @name 冰潮的涡旋
 * @cost 3*Cryo
 * @description
 * 造成2点冰元素伤害，如果本角色未附属冷酷之心，则使其附属冷酷之心。
 */
define skill {
  id 11062 as private IcetideVortex;
  until "v7.2.0";
  skillType elemental;
  cost DiceType.Cryo, 3;
  noEnergy;
  const hasHeart = :self.hasStatus(Grimheart);
  :damage(DamageType.Cryo, 2);
  if (!hasHeart) {
    :characterStatus(Grimheart, :self);
  }
  if (!:query($.my.summon.def(LightfallSword))) {
    :gainEnergy(1, :self);
  }
};

/**
 * @id 111061
 * @name 冷酷之心
 * @description
 * 所附属角色使用冰潮的涡旋时：移除此状态，使本次伤害+3。
 */
define status {
  id 111061 as private Grimheart;
  until "v7.2.0";
  on increaseSkillDamage {
    when :( :e.damageInfo.via.definition.id === IcetideVortex );
    :e.increaseDamage(3);
    :dispose();
  };
};

/**
 * @id 1112
 * @name 菲米尼
 * @hp 10
 * @energy 2
 * @description
 * 繁星丽天，孤怀寒芒。
 */
define character {
  id 1112 as private Freminet;
  until "v7.2.0";
  tags cryo, claymore, fontaine, fatui, ousia;
  health 10;
  energy 2;
  skills FlowingEddies, PressurizedFloe, ShadowhuntersAmbush;
};

/**
 * @id 111121
 * @name 佩伊刻计
 * @description
 * 我方每抓1张牌后：此牌累积1层「压力阶级」。
 * 所附属角色使用浮冰增压时：如果「压力阶级」至少有2层，则移除此效果，使技能少花费1元素骰，且如果此技能结算后「压力阶级」至少有4层，则再额外造成3点物理伤害。
 */
define status {
  id 111121 as private PersTimer;
  until "v7.2.0";
  variable level, 0;
  variable triggerOnUseSkill, 0 {
    visible false;
  };
  on drawCard {
    :variables.level += 1;
  };
  on deductOmniDiceSkill {
    when :( :e.action.skill.definition.id === PressurizedFloe );
    if (:variables.level >= 2) {
      :e.deductOmniCost(1);
    }
  };
  on useSkill {
    // 只有当使用技能前实体存在时才触发
    when :( :variables.triggerOnUseSkill );
    :variables.triggerOnUseSkill = 0;
    if (:variables.level >= 4) {
      :damage(DamageType.Physical, 3);
    }
    if (:variables.level >= 2) {
      :dispose();
    }
  };
};

/**
 * @id 1113
 * @name 罗莎莉亚
 * @hp 10
 * @energy 2
 * @description
 * 「黑影源于光明，光明却不统御黑影。」
 */
define character {
  id 1113 as private Rosaria;
  until "v7.2.0";
  tags cryo, pole, mondstadt;
  health 10;
  energy 2;
  skills SpearOfTheChurch, RavagingConfession, RitesOfTermination;
};

/**
 * @id 1117
 * @name 米卡
 * @hp 10
 * @energy 2
 * @description
 * 翎羽如穗，绘摹殊境。
 */
define character {
  id 1117 as private Mika;
  until "v7.2.0";
  tags cryo, pole, mondstadt;
  health 10;
  energy 2;
  skills SpearOfFavoniusArrowsPassage,
    StarfrostSwirl,
    SkyfeatherSong,
    ReconnaissanceExperience;
};

/**
 * @id 1202
 * @name 行秋
 * @hp 10
 * @energy 2
 * @description
 * 「怎么最近小说里的主角，都是些私塾里的学生…」
 */
define character {
  id 1202 as private Xingqiu;
  until "v7.2.0";
  tags hydro, sword, liyue;
  health 10;
  energy 2;
  skills GuhuaStyle, FatalRainscreen, Raincutter;
};

/**
 * @id 1203
 * @name 莫娜
 * @hp 10
 * @energy 3
 * @description
 * 无论胜负平弃，都是命当如此。
 */
define character {
  id 1203 as private Mona;
  until "v7.2.0";
  tags hydro, catalyst, mondstadt;
  health 10;
  energy 3;
  skills RippleOfFate,
    MirrorReflectionOfDoom,
    StellarisPhantasm,
    IllusoryTorrent;
};

/**
 * @id 1215
 * @name 塔利雅
 * @hp 10
 * @energy 2
 * @description
 * 悠悠圣歌，酿风成诗。
 */
define character {
  id 1215 as private Dahlia;
  until "v7.2.0";
  tags hydro, sword, mondstadt;
  health 10;
  energy 2;
  skills FavoniusBladeworkRitual, ImmersiveOrdinance, RadiantPsalter;
};

/**
 * @id 12171
 * @name 月露泼降
 * @cost 1*Hydro, 2*Void
 * @description
 * 造成1点水元素伤害。
 * 本局游戏中，敌方累计受到3次月曜反应后，如果我方手牌中存在附着有费用降低的卡牌，则将随机1张附着有费用降低的手牌置于牌组顶，然后再造成1点草元素伤害。（每回合1次）
 */
define skill {
  id 12171 as private MoondewCascade;
  until "v7.2.0";
  skillType normal;
  cost DiceType.Hydro, 1;
  cost DiceType.Void, 2;
  :damage(DamageType.Hydro, 1);
};

/**
 * @id 12176
 * @name 月露泼降
 * @cost
 * @description
 *
 */
define skill {
  id 12176 as private MoondewCascadePassive;
  until "v7.2.0";
  skillType passive {
    associateExtension LunarReactionExtension;
    on useSkill {
      asSkillType normal;
      when :(
        :getExtensionState().reactionCount[flip(:self.who)] >= 3 &&
          :e.skill.definition.id === MoondewCascade &&
          :query($.my.hand.with($.def(CostReduction)))
      );
      usage perRound, 1 { name usagePerRound2; };
      const candidates = :queryAll($.my.hand.with($.def(CostReduction)));
      if (candidates.length > 0) {
        const target = :random(candidates);
        :undrawCards([target], "top");
        :damage(DamageType.Dendro, 1);
      }
    };
  };
};

/**
 * @id 12174
 * @name 月兆祝赐·借汝月光
 * @cost
 * @description
 * 【被动】本局游戏中，敌方受到感电反应/绽放反应/结晶(水)反应时，改为月感电/月绽放/月结晶反应。
 * 敌方受到月感电/月绽放/月结晶反应后：造成1点雷元素伤害/草元素伤害/岩元素伤害。（每回合1次）
 */
define skill {
  id 12174 as private MoonsignBenedictionMoonlightLentUntoYou;
  until "v7.2.0";
  skillType passive {
    on reaction {
      listenTo all;
      when :(
        !:e.target.isMine() &&
          (
            [
              Reaction.LunarElectroCharged,
              Reaction.LunarBloom,
              Reaction.LunarCrystallizeHydro,
            ] as Reaction[]
          ).includes(:e.type)
      );
      usage perRound, 1 { name usagePerRound1; };
      if (:e.type === Reaction.LunarElectroCharged) {
        :damage(DamageType.Electro, 1, $.macros.oppActivePrioritized);
      } else if (:e.type === Reaction.LunarBloom) {
        :damage(DamageType.Dendro, 1, $.macros.oppActivePrioritized);
      } else if (:e.type === Reaction.LunarCrystallizeHydro) {
        :damage(DamageType.Geo, 1, $.macros.oppActivePrioritized);
      }
    };
  };
};

/**
 * @id 1302
 * @name 香菱
 * @hp 10
 * @energy 2
 * @description
 * 身为一个厨师，她几乎什么都做得到。
 */
define character {
  id 1302 as private Xiangling;
  until "v7.2.0";
  tags pyro, pole, liyue;
  health 10;
  energy 2;
  skills DoughFu, GuobaAttack, Pyronado;
};

/**
 * @id 1309
 * @name 迪希雅
 * @hp 10
 * @energy 2
 * @description
 * 鹫鸟的眼睛，狮子的灵魂，沙漠自由的女儿。
 */
define character {
  id 1309 as private Dehya;
  until "v7.2.0";
  tags pyro, claymore, sumeru, eremite;
  health 10;
  energy 2;
  skills SandstormAssault,
    MoltenInferno,
    LeonineBite,
    IncinerationDrive,
    FierySanctumRedmanesBlood;
};

/**
 * @id 1512
 * @name 蓝砚
 * @hp 10
 * @energy 2
 * @description
 * 巧燕衔枝，欣悦盈门。
 */
define character {
  id 1512 as private LanYan;
  until "v7.2.0";
  tags anemo, catalyst, liyue;
  health 10;
  energy 2;
  skills BlackPheasantStridesOnWater, SwallowwispPinionDance, LustrousMoonrise;
};

/**
 * @id 1514
 * @name 梦见月瑞希
 * @hp 10
 * @energy 2
 * @description
 * 愁云拂散，梦间月明。
 */
define character {
  id 1514 as private YumemizukiMizuki;
  until "v7.2.0";
  tags anemo, catalyst, inazuma;
  health 10;
  energy 2;
  skills PureHeartPureDreams,
    AisaUtamakuraPilgrimage,
    AnrakuSecretSpringTherapy;
};

/**
 * @id 1517
 * @name 法尔伽
 * @hp 12
 * @energy 3
 * @description
 * 凡铁之剑，斩魔之锋。
 */
define character {
  id 1517 as private Varka;
  until "v7.2.0";
  tags anemo, claymore, mondstadt;
  health 12;
  energy 3;
  skills FavoniusBladeworkDancingRadiance,
    LieFengJiangZhui,
    NorthwindAvatar,
    FourWindsAscension,
    AzureDevour;
};

/**
 * @id 321020
 * @name 赤王陵
 * @cost 1*Aligned
 * @description
 * 对方累积抓4张牌后：弃置此牌，在对方牌库顶生成2张禁忌知识。然后直到本回合结束前，对方每抓1张牌，就立刻生成1张禁忌知识，随机地置入对方牌库中。
 */
define support {
  id 321020 as private TheMausoleumOfKingDeshret;
  until "v7.2.0";
  cost DiceType.Aligned, 1;
  tags place;
  variable drawnCardCount, 0;
  on drawCard {
    when :( :e.who !== :self.who );
    listenTo all;
    :variables.drawnCardCount += 1;
    if (:variables.drawnCardCount === 4) {
      :combatStatus(TheMausoleumOfKingDeshretInEffect, "opp");
      :dispose();
    }
  };
};

/**
 * @id 301022
 * @name 赤王陵（生效中）
 * @description
 * 直到本回合结束前，所在阵营每抓1张牌，就立刻生成1张禁忌知识，随机地置入牌库中。
 */
define combatStatus {
  id 301022 as private TheMausoleumOfKingDeshretInEffect;
  until "v7.2.0";
  oneDuration;
  on selfEnter {
    :createPileCards(ForbiddenKnowledge, 2, "top");
  };
  on drawCard {
    :createPileCards(ForbiddenKnowledge, 1, "random");
  };
};

/**
 * @id 321036
 * @name 汐印石
 * @cost
 * @description
 * 行动阶段开始时：赋予敌方随机1张手牌费用增加和不可调和。
 * 可用次数：2
 */
define support {
  id 321036 as private TidesealStone;
  until "v7.2.0";
  tags place;
  on actionPhase {
    when :( :oppPlayer.hands.length > 0 );
    usage 2;
    const target = :random(:oppPlayer.hands);
    :attachCostIncrease(target);
    :attach(NoTuningAllowed, target);
  };
};

/**
 * @id 322035
 * @name 彩特琳德
 * @cost
 * @description
 * 敌方打出名称不存在于我方本局最初牌组的牌时：治疗我方受伤最多的角色1点。（每回合2次）
 */
define support {
  id 322035 as private Zeitlind;
  until "v7.2.0";
  tags ally;
  on playCard {
    when :( :e.who !== :self.who && !:isInInitialPile(:e.card, "my") );
    listenTo all;
    usage perRound, 2;
    :abortPreview();
    :heal(1, $.macros.myMostInjured);
  };
};

/**
 * @id 330016
 * @name 统一盟誓
 * @description
 * 投掷阶段：总是投出3个万能元素骰。
 * 我方引发元素反应时：造成的伤害+1。
 * 我方引发元素反应后：治疗我方受伤最多角色1点。
 */
define combatStatus {
  id 330016 as private PledgeOfUnity;
  until "v7.2.0";
  on roll {
    :e.fixDice(DiceType.Omni, 3);
  };
  on increaseDamage {
    when :( :e.getReaction() );
    :e.increaseDamage(1);
  };
  // 实为敌方受到元素反应伤害后
  on damaged {
    listenTo all;
    when :( !:e.target.isMine() && :e.reactions.length > 0 );
    :heal(1, $.macros.myMostInjured);
  };
};

/**
 * @id 332044
 * @name 以极限之名
 * @cost 4*Aligned
 * @description
 * 交换双方手牌，然后手牌较少的一方抓牌直到手牌数等同于手牌多的一方。
 */
define eventCard {
  id 332044 as private InTheNameOfTheExtreme;
  until "v7.2.0";
  cost DiceType.Aligned, 4;
  :swapPlayerHandCards();
  const oppHandsCount = :oppPlayer.hands.length;
  const myHandsCount = :player.hands.length;
  if (oppHandsCount < myHandsCount) {
    :drawCards(myHandsCount - oppHandsCount, { who: "opp" });
  } else if (oppHandsCount > myHandsCount) {
    :drawCards(oppHandsCount - myHandsCount, { who: "my" });
  }
};

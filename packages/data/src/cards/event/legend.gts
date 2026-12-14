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

import { $, DiceType, flip, type CardHandle } from "@gi-tcg/core/data";
import { DisperseTheCalamity, SanctifyTheDefiled } from "./other.gts";
import { IneffectiveWhenPlayed } from "../../commons.gts";

/**
 * @id 330001
 * @name 旧时庭园
 * @cost 1*Legend
 * @description
 * 我方有角色已装备「武器」或「圣遗物」时，才能打出：本回合中，我方下次打出「武器」或「圣遗物」装备牌时少花费2个元素骰。
 * （整局游戏只能打出一张「秘传」卡牌；这张牌一定在你的起始手牌中）
 */
define eventCard {
  id 330001 as AncientCourtyard;
  since "v3.8.0";
  legend;
  filter :(
    :query(
      $.my.character
        .has($.equipped.tag("weapon"))
        .union($.my.character.has($.equipped.tag("artifact"))),
    )
  );
  :combatStatus(AncientCourtyardInEffect);
};

/**
 * @id 300001
 * @name 旧时庭园（生效中）
 * @description
 * 本回合中，我方下次打出「武器」或「圣遗物」装备牌时：少花费2个元素骰。
 */
define combatStatus {
  id 300001 as private AncientCourtyardInEffect;
  since "v3.8.0";
  oneDuration;
  once deductOmniDiceCard {
    when :( :e.hasOneOfCardTag("weapon", "artifact") );
    :e.deductOmniCost(2);
  };
};

/**
 * @id 330002
 * @name 磐岩盟契
 * @cost 1*Legend
 * @description
 * 我方剩余元素骰数量为0时，才能打出：生成2个不同的基础元素骰。
 * （整局游戏只能打出一张「秘传」卡牌；这张牌一定在你的起始手牌中）
 */
define eventCard {
  id 330002 as CovenantOfRock;
  since "v3.8.0";
  legend;
  filter :( :player.dice.length === 0 );
  :generateDice("randomElement", 2);
};

/**
 * @id 330003
 * @name 愉舞欢游
 * @cost 1*Legend
 * @description
 * 我方出战角色的元素类型为冰/水/火/雷/草时，才能打出：对我方所有具有元素附着的角色，附着我方出战角色类型的元素。
 * （整局游戏只能打出一张「秘传」卡牌；这张牌一定在你的起始手牌中）
 */
define eventCard {
  id 330003 as JoyousCelebration;
  since "v4.0.0";
  legend;
  filter :(
    (
      [
        DiceType.Cryo,
        DiceType.Hydro,
        DiceType.Pyro,
        DiceType.Electro,
        DiceType.Dendro,
      ] as (DiceType | undefined)[]
    ).includes(:query($.my.active)?.element())
  );
  const element = :query($.my.active)!.element() as 1 | 2 | 3 | 4 | 7;
  // 先挂后台再挂前台（避免前台被超载走导致结算错误）
  :apply(element, $.my.standby.var("aura", "!=", 0));
  :apply(element, $.my.active.var("aura", "!=", 0));
};

/**
 * @id 330004
 * @name 自由的新风
 * @cost 1*Legend
 * @description
 * 本回合中，轮到我方行动期间有对方角色被击倒时：本次行动结束后，我方可以再连续行动一次。
 * 可用次数：1
 * （整局游戏只能打出一张「秘传」卡牌；这张牌一定在你的起始手牌中）
 */
define eventCard {
  id 330004 as FreshWindOfFreedom;
  since "v4.1.0";
  legend;
  :combatStatus(FreshWindOfFreedomInEffect);
};

/**
 * @id 300002
 * @name 自由的新风（生效中）
 * @description
 * 本回合中，轮到我方行动期间有对方角色被击倒时：本次行动结束后，我方可以再连续行动一次。
 * 可用次数：1
 */
define combatStatus {
  id 300002 as FreshWindOfFreedomInEffect;
  since "v4.1.0";
  oneDuration;
  on defeated {
    when :(
      :isMyTurn() &&
        !:oppPlayer.declaredEnd &&
        !:e.target.isMine() &&
        (:phase === "action" ||
          :player.defeatedSwitching ||
          :oppPlayer.defeatedSwitching)
    );
    listenTo all;
    usage 1;
    :continueNextTurn();
  };
};

/**
 * @id 330005
 * @name 万家灶火
 * @cost 1*Legend
 * @description
 * 第1回合打出此牌时：如果我方牌组中初始包含至少4/2张不同的「天赋」牌，则抓2/1张「天赋」牌。
 * 第2回合及以后打出此牌时：我方抓当前的回合数-1数量的牌。（最多抓4张）
 * （整局游戏只能打出一张「秘传」卡牌；这张牌一定在你的起始手牌中）
 * 【此卡含描述变量】
 */
define eventCard {
  id 330005 as InEveryHouseAStove;
  since "v4.2.0";
  legend;
  replaceDescription "[T]", ((st) => st.roundNumber);
  filter :{
    if (:roundNumber === 1) {
      return (
        new Set(
          :player.initialPile
            .filter((card) => card.tags.includes("talent"))
            .map((card) => card.id),
        ).size >= 2
      );
    } else {
      return true;
    }
  };
  if (:roundNumber === 1) {
    const initTalentDefIds = :player.initialPile
      .filter((card) => card.tags.includes("talent"))
      .map((card) => card.id);
    const size = new Set(initTalentDefIds).size;
    if (size >= 4) {
      :drawCards(2, { withTag: "talent" });
    } else if (size >= 2) {
      :drawCards(1, { withTag: "talent" });
    }
  } else {
    const count = Math.min(:roundNumber - 1, 4);
    :drawCards(count);
  }
};

/**
 * @id 300003
 * @name 裁定之时（生效中）
 * @description
 * 本回合中，我方打出事件牌后：赋予我方手牌中所有事件牌无效化。
 * 本回合中，我方舍弃手牌后：将我方手牌中2张当前元素骰费用最高的卡牌置入牌组底。
 */
define combatStatus {
  id 300003 as PassingOfJudgmentInEffect;
  oneDuration;
  on playCard {
    when :( :e.card.definition.type === "eventCard" );
    // 实际无可用次数限制，以状态描述为准
    for (const hand of :player.hands) {
      if (hand.definition.type === "eventCard") {
        :attach(IneffectiveWhenPlayed, hand);
      }
    }
  };
  on discard {
    when :( :e.from.type === "hands" );
    const maxCostHands = :maxCostHands(2);
    :undrawCards(maxCostHands, "bottom");
  };
};

/**
 * @id 330006
 * @name 裁定之时
 * @cost 1*Legend
 * @description
 * 本回合中，敌方下次打出事件牌后：赋予敌方手牌中所有事件牌无效化。
 * 本回合中，敌方舍弃手牌后：将敌方手牌中2张当前元素骰费用最高的卡牌置入牌组底。
 * （整局游戏只能打出一张「秘传」卡牌；这张牌一定在你的起始手牌中）
 */
define eventCard {
  id 330006 as PassingOfJudgment;
  since "v4.3.0";
  legend;
  :combatStatus(PassingOfJudgmentInEffect, "opp");
};

/**
 * @id 330007
 * @name 抗争之日·碎梦之时
 * @cost 1*Legend
 * @description
 * 本回合中，目标我方角色受到的伤害-1。（最多生效4次）
 * （整局游戏只能打出一张「秘传」卡牌；这张牌一定在你的起始手牌中）
 */
define eventCard {
  id 330007 as DayOfResistanceMomentOfShatteredDreams;
  since "v4.5.0";
  legend;
  addTarget $.my.character;
  :characterStatus(
    DayOfResistanceMomentOfShatteredDreamsInEffect,
    :e.targets[0],
  );
};

/**
 * @id 300004
 * @name 抗争之日·碎梦之时（生效中）
 * @description
 * 本回合中，所附属角色受到的伤害-1。
 * 可用次数：4
 */
define status {
  id 300004 as private DayOfResistanceMomentOfShatteredDreamsInEffect;
  since "v4.5.0";
  tags barrier;
  oneDuration;
  on decreaseDamaged {
    usage 4;
    :e.decreaseDamage(1);
  };
};

/**
 * @id 330008
 * @name 旧日鏖战
 * @cost 1*Legend
 * @description
 * 敌方出战角色失去1点充能。
 * （整局游戏只能打出一张「秘传」卡牌；这张牌一定在你的起始手牌中）
 */
define eventCard {
  id 330008 as ViciousAncientBattle;
  since "v4.7.0";
  legend;
  :query($.opp.active)?.loseEnergy(1);
};

/**
 * @id 300005
 * @name 赦免宣告（生效中）
 * @description
 * 所附属角色免疫冻结、眩晕、石化等无法使用技能的效果，并且该角色为「出战角色」时不会因效果而切换。
 * 持续回合：2
 */
define status {
  id 300005 as EdictOfAbsolutionInEffect;
  since "v5.0.0";
  tags immuneControl;
  duration 2;
};

/**
 * @id 330009
 * @name 赦免宣告
 * @cost 1*Aligned, 1*Legend
 * @description
 * 治疗目标角色2点。
 * 目标角色免疫冻结、眩晕、石化等无法使用技能的效果，并且该角色为「出战角色」时不会因效果而切换，持续2个回合。
 * （整局游戏只能打出一张「秘传」卡牌；这张牌一定在你的起始手牌中）
 */
define eventCard {
  id 330009 as EdictOfAbsolution;
  since "v5.0.0";
  cost DiceType.Aligned, 1;
  legend;
  addTarget $.my.character;
  :heal(2, :e.targets[0]);
  :characterStatus(EdictOfAbsolutionInEffect, :e.targets[0]);
};

/**
 * @id 300007
 * @name 斗争之火（生效中）
 * @description
 * 附属角色本回合造成的伤害+1。（可叠加）
 */
define status {
  id 300007 as FlamesOfWarInEffect;
  oneDuration;
  variable increasedDamage, 1;
  on increaseSkillDamage {
    :e.increaseDamage(:variables.increasedDamage);
  };
};

/**
 * @id 300006
 * @name 斗争之火
 * @description
 * 此牌会记录本回合你对敌方角色造成的伤害，记为「斗志」。
 * 行动阶段开始时：若此牌是场上「斗志」最高的斗争之火，则清空此牌的「斗志」，使我方出战角色本回合造成的伤害+1。
 */
define support {
  id 300006 as FlamesOfWar;
  undiscoverable;
  variable spirit, 0;
  on dealDamage {
    if (!:e.target.isMine()) {
      :variables.spirit += :e.totalValue;
    }
  };
  on actionPhase {
    usage perRound, 1 {
      name usagePerRound;
    };
    const mySpirit = :variables.spirit;
    const oppSupport = :query($.opp.support.def(FlamesOfWar));
    const oppSpirit = oppSupport?.variables.spirit ?? 0;
    if (mySpirit > oppSpirit) {
      :characterStatus(FlamesOfWarInEffect, $.my.active);
      :variables.spirit = 0;
      // 判断胜利后，另一方的斗争之火不再结算
      if (oppSupport) {
        oppSupport.variables.usagePerRound = 0;
      }
    }
  };
};

/**
 * @id 330010
 * @name 归火圣夜巡礼
 * @cost 1*Legend
 * @description
 * 在双方场上生成斗争之火，然后我方场上的斗争之火的「斗志」+1。（斗争之火会将各自阵营对对方造成的伤害记录为「斗志」，每回合行动阶段开始时「斗志」较高的一方会清空「斗志」，使当前出战角色在本回合中造成的伤害+1。）
 * （整局游戏只能打出一张「秘传」卡牌；这张牌一定在你的起始手牌中）
 */
define eventCard {
  id 330010 as PilgrimageOfTheReturnOfTheSacredFlame;
  since "v5.3.0";
  legend;
  let myFlame = :query($.my.support.def(FlamesOfWar)) ?? null;
  type FlameEntity = typeof myFlame;
  const oppFlame = :query($.opp.support.def(FlamesOfWar)) ?? null;
  if (!myFlame) {
    myFlame = :createEntity("support", FlamesOfWar, {
      who: :self.who,
      type: "supports",
    }) as FlameEntity;
  }
  myFlame?.addVariable("spirit", 1);
  if (!oppFlame) {
    :createEntity("support", FlamesOfWar, {
      who: flip(:self.who),
      type: "supports",
    });
  }
};

/**
 * @id 330011
 * @name 为「死」而战
 * @cost 1*Aligned, 1*Legend
 * @description
 * 抓1张牌。
 * 我方场上每存在一个被击倒的角色：我方剩余全体角色+2最大生命上限。
 * （整局游戏只能打出一张「秘传」卡牌；这张牌一定在你的起始手牌中）
 */
define eventCard {
  id 330011 as FightForDeath;
  since "v5.7.0";
  cost DiceType.Aligned, 1;
  legend;
  :drawCards(1);
  const defeatedCount = :queryAll($.my.character.onlyDefeated).length;
  if (defeatedCount > 0) {
    const increasedValue = defeatedCount * 2;
    :increaseMaxHealth(increasedValue, $.my.character);
  }
};

/**
 * @id 330012
 * @name 「沙中遗事」
 * @cost 1*Legend
 * @description
 * 挑选一项：
 * 将敌方1张当前元素骰费用最高的手牌置于牌组底。
 * 或
 * 将我方所有手牌置于牌组底，然后抓相同数量+1张手牌。
 * （整局游戏只能打出一张「秘传」卡牌；这张牌一定在你的起始手牌中）
 */
define eventCard {
  id 330012 as LostLegaciesInTheSand;
  since "v6.2.0";
  legend;
  :selectAndPlay([DisperseTheCalamity, SanctifyTheDefiled]);
};

/**
 * @id 300010
 * @name 另一侧的霜月（生效中）
 * @description
 * 行动阶段开始时：赋予我方随机1张手牌费用降低。
 */
define combatStatus {
  id 300010 as TheOtherSideOfTheFrostmoonInEffect;
  on actionPhase {
    const target = :random(:queryAll($.macros.myHandsNotFree));
    if (target) {
      :attachCostReduction(target);
    }
  };
};

/**
 * @id 330013
 * @name 另一侧的霜月
 * @cost 1*Legend
 * @description
 * 打出及每个行动阶段开始时：赋予我方随机1张手牌费用降低。
 * （整局游戏只能打出一张「秘传」卡牌；这张牌一定在你的起始手牌中）
 */
define eventCard {
  id 330013 as TheOtherSideOfTheFrostmoon;
  since "v6.6.0";
  legend;
  const target = :random(:queryAll($.macros.myHandsNotFree));
  if (target) {
    :attachCostReduction(target);
  }
  :combatStatus(TheOtherSideOfTheFrostmoonInEffect);
};

/**
 * @id 330014
 * @name 三月重临
 * @cost 3*Aligned, 1*Legend
 * @description
 * 舍弃3张当前元素骰费用最高的手牌。
 * 下个回合开始时，治疗我方场上所有角色3点。
 * 下下个回合开始时，将所舍弃的3张牌加入手牌，并赋予这些牌3层费用降低。
 * （整局游戏只能打出一张「秘传」卡牌；这张牌一定在你的起始手牌中）
 */
define eventCard {
  id 330014 as ReturnOfTheThreeMoons;
  since "v7.1.0";
  cost DiceType.Aligned, 3;
  legend;
  :combatStatus(MoonlitRadiance);
  :combatStatus(TheReturn);
}

/**
 * @id 300011
 * @name 月华
 * @description
 * 行动阶段开始时：治疗我方场上所有角色3点。
 */
define combatStatus {
  id 300011 as MoonlitRadiance;
  once actionPhase {
    :heal(3, $.my.character);
  };
};

/**
 * @id 300012
 * @name 重临
 * @description
 * 行动阶段开始时：若此牌倒计时为0，则将所舍弃的3张牌加入手牌，并赋予这些牌3层费用降低。
 */
define combatStatus {
  id 300012 as TheReturn;
  variable card0Id, 0;
  variable card1Id, 0;
  variable card2Id, 0;
  on selfEnter {
    const originalHandIds = :player.hands.map((card) => card.id);
    const discardCards = :discardMaxCostHands(3);
    const cardsToRecreate = discardCards.toSorted(
      (a, b) => originalHandIds.indexOf(b.id) - originalHandIds.indexOf(a.id),
    );
    const slots = [...["card0Id", "card1Id", "card2Id"] as const];
    for (const card of cardsToRecreate) {
      const slot = slots.shift();
      if (slot) {
        :variables[slot] = card.definition.id;
      }
    }
  };
  on actionPhase {
    usage 2 { autoDispose false; };
  };
  on actionPhase {
    when :( :variables.usage <= 0 );
    for (const cardId of [
      :variables.card0Id,
      :variables.card1Id,
      :variables.card2Id,
    ]) {
      if (!cardId) {
        continue;
      }
      const card = :createHandCard(cardId as CardHandle);
      if (card) {
        :attachCostReduction(card, 3);
      }
    }
    :dispose();
  };
};

/**
 * @id 330015
 * @name 浮槃之歌
 * @cost 2*Aligned, 1*Legend
 * @description
 * 我方队伍中存在3种不同元素类型的角色时才可打出，将我方3个元素骰转换为万能元素，本局游戏中我方投掷阶段：总是投出3个万能元素骰。
 * 我方引发元素反应时：造成的伤害+1。（每回合3次）
 * 我方引发元素反应后：治疗我方受伤最多角色1点。（每回合3次）
 * （整局游戏只能打出一张「秘传」卡牌；这张牌一定在你的起始手牌中）
 */
define eventCard {
  id 330015 as StreamingSong;
  since "v7.2.0";
  undiscoverable;
  cost DiceType.Aligned, 2;
  legend;
  filter :(
    new Set(:queryAll($.my.character.includesDefeated).map((c) => c.element()))
      .size >= 3
  );
  :convertDice(DiceType.Omni, 3);
  :combatStatus(PledgeOfUnity);
};

/**
 * @id 330016
 * @name 统一盟誓
 * @description
 * 投掷阶段：总是投出3个万能元素骰。
 * 我方引发元素反应时：造成的伤害+1。（每回合3次）
 * 我方引发元素反应后：治疗我方受伤最多角色1点。（每回合3次）
 */
define combatStatus {
  id 330016 as PledgeOfUnity;
  since "v7.2.0";
  on roll {
    :e.fixDice(DiceType.Omni, 3);
  };
  on increaseDamage {
    when :( :e.getReaction() );
    usage perRound, 3;
    :e.increaseDamage(1);
  };
  // 实为敌方受到元素反应伤害后
  on damaged {
    listenTo all;
    when :( !:e.target.isMine() && :e.reactions.length > 0 );
    usage perRound, 3;
    :heal(1, $.macros.myMostInjured);
  };
};

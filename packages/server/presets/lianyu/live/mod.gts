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
  DamageType,
  DiceType,
  type SkillHandle,
  type StatusHandle,
  type SummonHandle,
  type EquipmentHandle,
  type ExtensionHandle,
  type CombatStatusHandle,
} from "#custom-data-loader";

const TheMausoleumOfKingDeshretInEffect = 301022 as CombatStatusHandle;

/**
 * @id 321020
 * @name 赤王陵
 * @cost 1*Aligned
 * @description
 * 对方累积抓3张牌后：弃置此牌，在对方牌库顶生成2张禁忌知识。然后直到本回合结束前，对方每抓1张牌，就立刻生成1张禁忌知识，随机地置入对方牌库中。
 */
define support {
  id 321020 as TheMausoleumOfKingDeshret;
  description "<color=#FFFFFFFF>对方累积抓3张牌后：</color>弃置此牌，在对方牌库顶生成2张<color=#FFFFFFFF>$[K2004]</color>。然后直到本回合结束前，对方每抓1张牌，就立刻生成1张<color=#FFFFFFFF>$[K2004]</color>，随机地置入对方牌库中。";
  cost DiceType.Aligned, 1;
  tags place;
  variable drawnCardCount, 0;
  on drawCard {
    when :( :e.who !== :self.who );
    listenTo all;
    :variables.drawnCardCount += 1;
    if (:variables.drawnCardCount === 3) {
      :combatStatus(TheMausoleumOfKingDeshretInEffect, "opp");
      :dispose();
    }
  };
};

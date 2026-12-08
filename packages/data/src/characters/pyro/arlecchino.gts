// Copyright (C) 2024 Guyutongxue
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
  type EquipmentHandle,
} from "@gi-tcg/core/data";
import { BondOfLife, BondOfLifeOnDamaged } from "../../commons.gts";

/**
 * @id 113141
 * @name 血偿勒令
 * @description
 * 我方角色受到伤害后：我方受到伤害的角色和敌方阿蕾奇诺均附属2层生命之契。
 * 可用次数：3
 */
define combatStatus {
  id 113141 as BlooddebtDirective;
  since "v5.4.0";
  on damaged {
    usage 3;
    if (:e.target.variables.alive) {
      :characterStatus(BondOfLife, :e.target, {
        overrideVariables: { usage: 2 },
      });
    }
    :characterStatus(BondOfLife, $.opp.character.def(Arlecchino), {
      overrideVariables: { usage: 2 },
    });
  };
};

/**
 * @id 13141
 * @name 斩首之邀
 * @cost 1*Pyro, 2*Void
 * @description
 * 造成2点物理伤害，若可能，消耗目标至多3层生命之契，提高等量伤害。
 */
define skill {
  id 13141 as InvitationToABeheading;
  skillType normal;
  cost DiceType.Pyro, 1;
  cost DiceType.Void, 2;
  let increasedValue = 0;
  const bond = :query($.typeStatus.def(BondOfLife).at($.opp.active));
  if (bond) {
    increasedValue = Math.min(3, bond.variables.usage);
  }
  :damage(DamageType.Physical, 2 + increasedValue);
};

/**
 * @id 13142
 * @name 万相化灰
 * @cost 3*Pyro
 * @description
 * 在对方场上生成3层血偿勒令，然后造成2点火元素伤害。
 */
define skill {
  id 13142 as AllIsAsh;
  skillType elemental;
  cost DiceType.Pyro, 3;
  :combatStatus(BlooddebtDirective, "opp");
  :damage(DamageType.Pyro, 2);
};

/**
 * @id 13143
 * @name 厄月将升
 * @cost 3*Pyro, 3*Energy
 * @description
 * 造成4点火元素伤害，移除自身所有生命之契，每移除1层，治疗自身1点。
 */
define skill {
  id 13143 as BalemoonRising;
  skillType burst;
  cost DiceType.Pyro, 3;
  cost DiceType.Energy, 3;
  :damage(DamageType.Pyro, 4);
  const bond = :query($.typeStatus.def(BondOfLife).at($.my.active));
  let healValue = 0;
  if (bond) {
    healValue = bond.variables.usage;
    bond.dispose();
  }
  :heal(healValue, :self);
};

/**
 * @id 13144
 * @name 唯厄月可知晓
 * @cost
 * @description
 * 角色不会受到厄月将升以外的治疗。
 * 自身附属生命之契时：角色造成的物理伤害变为火元素伤害。
 */
define skill {
  id 13144 as TheBalemoonAloneMayKnowPassive01;
  skillType passive {
    on cancelHealed {
      when :( :e.via.definition.id !== BalemoonRising );
      :e.cancel();
    };
    on modifySkillDamageType {
      when :( :e.type === DamageType.Physical && :self.hasStatus(BondOfLife) );
      :e.changeDamageType(DamageType.Pyro);
    };
  };
};

/**
 * @id 13146
 * @name 唯厄月可知晓
 * @cost
 * @description
 * 角色不会受到厄月将升以外的治疗。
 * 自身附属生命之契时：角色造成的物理伤害变为火元素伤害。
 */
define skill {
  id 13146 as TheBalemoonAloneMayKnowPassive02;
  skillType passive {
    reserved;
  };
};

const PassiveDecreaseDamagedTriggered = customEvent("arlecchino/passiveDecreaseDamagedTriggered");

/**
 * @id 13147
 * @name 唯厄月可知晓
 * @cost
 * @description
 * 角色不会受到厄月将升以外的治疗。
 * 自身附属生命之契时：角色造成的物理伤害变为火元素伤害。
 */
define skill {
  id 13147 as TheBalemoonAloneMayKnowPassive03;
  skillType passive {
    on decreaseDamaged {
      when :( :self.hasEquipment(AllReprisalsAndArrearsMineToBear) );
      const bond = :self.hasStatus(BondOfLife);
      if (bond) {
        :e.decreaseDamage(1);
        :emitCustomEvent(PassiveDecreaseDamagedTriggered);
      }
    };
    on PassiveDecreaseDamagedTriggered {
      const bond = :self.hasStatus(BondOfLife);
      bond?.consumeUsage(1);
    }
    // 生命之契：所附属角色受到伤害后：若伤害来自斩首之邀，减少3层。（无论增伤多少）
    on BondOfLifeOnDamaged {
      bypassDefeatedFilter;
      listenTo all;
      when :( !:e.entity.isMine() && :e.arg.damages[0].via.definition.id === InvitationToABeheading )
      :consumeUsage(3, :e.entity.cast<"status">());
    }
  };
};

/**
 * @id 1314
 * @name 阿蕾奇诺
 * @hp 10
 * @energy 3
 * @description
 * 繁星晦暗，厄月孤存。
 */
define character {
  id 1314 as Arlecchino;
  since "v5.4.0";
  tags pyro, pole, fatui;
  health 10;
  energy 3;
  skills InvitationToABeheading,
    AllIsAsh,
    BalemoonRising,
    TheBalemoonAloneMayKnowPassive01,
    TheBalemoonAloneMayKnowPassive03;
};

/**
 * @id 213141
 * @name 所有的仇与债皆由我偿…
 * @cost 1*Pyro
 * @description
 * 战斗行动：我方出战角色为阿蕾奇诺时，对该角色打出，使阿蕾奇诺附属3层生命之契。
 * 装备有此牌的阿蕾奇诺受到伤害时：如果阿蕾奇诺附属了生命之契，则消耗1层生命之契，抵消1点伤害。
 * （牌组中包含阿蕾奇诺，才能加入牌组）
 */
define card {
  id 213141 as AllReprisalsAndArrearsMineToBear;
  since "v5.4.0";
  cost DiceType.Pyro, 1;
  talent Arlecchino, action {
    on staged {
      :characterStatus(BondOfLife, :e.targets[0], {
        overrideVariables: { usage: 3 },
      });
      // 消耗生命之契增伤的部分在被动技能 13147 里
    };
  };
};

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
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import { $, Character, ref, setup, State, Support } from "#test";
import {
  ElementalTransfigurationFrozenBlessing,
  FrozenBlessingColdWater,
} from "@gi-tcg/data/internal/cards/support/blessing.gts";
import {
  Citlali,
  DawnfrostDarkstar,
  NightsoulsBlessing,
} from "@gi-tcg/data/internal/characters/cryo/citlali.gts";
import { Aura } from "@gi-tcg/typings";
import { test } from "vitest";

test("citlali: Itzpapa hits only once when Frozen Blessing prompts a selection", async () => {
  const target = ref();
  const c = setup(
    <State>
      <Character my active def={Citlali} />
      <Support my def={ElementalTransfigurationFrozenBlessing} />
      <Character opp active ref={target} health={10} aura={Aura.Hydro} />
    </State>,
  );
  // 冻结先记录一次夜魂值0->1，然后触发冻结猪油，再记录一次夜魂值1->2
  await c.me.skill(DawnfrostDarkstar);
  await c.me.selectCard(FrozenBlessingColdWater);

  c.expect($.my.typeStatus.def(NightsoulsBlessing)).toHaveVariable({
    nightsoul: 2,
  });
  // 1->2 是内层事件先结算，触发一次被动；0->1 外层后结算但是不按此时的夜魂值计入（而是目标夜魂值1）
  // 总伤害 10 - 2(E+冻结) - 1(被动)
  c.expect(target).toHaveVariable({ health: 7, aura: Aura.Cryo });
});

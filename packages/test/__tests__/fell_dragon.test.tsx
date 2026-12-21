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

import {
  $,
  Card,
  Character,
  Equipment,
  DiceCount,
  ref,
  setup,
  State,
  Summon,
  Support,
} from "#test";
import {
  BrokenSea,
  CollectibleFloatingDendroFungus,
  FellDragon,
  FellDragonsAwakening,
  GuardiansOath,
  InTheNameOfTheExtreme,
  NarrationFootnotes,
  Strategize,
  SunyataFlower,
} from "@gi-tcg/data/internal/cards/event/other.gts";
import {
  ArtfulGrapple,
  Yumkasaurus,
} from "@gi-tcg/data/internal/cards/equipment/techniques.gts";

import { Paimon } from "@gi-tcg/data/internal/cards/support/ally.gts";
import {
  Fischl,
  Oz,
} from "@gi-tcg/data/internal/characters/electro/fischl.gts";
import { Ushi } from "@gi-tcg/data/internal/characters/geo/arataki_itto.gts";
import { BakeKurage } from "@gi-tcg/data/internal/characters/hydro/sangonomiya_kokomi.gts";
import { Guoba } from "@gi-tcg/data/internal/characters/pyro/xiangling.gts";
import { test } from "vitest";

// https://github.com/piovium/genius-invokation/issues/1199

test.each([
  // 版本, 双方额外弃置的召唤物数量, 换手后断言数量，换手打出后断言效果量
  ["v6.1.0", 1, 1, 2], // 召唤物不满
  ["v6.1.0", 2, 5, 6], // 召唤物满层
  ["v6.2.0", 1, 4, 5], // 召唤物满层
] as const)(
  "Fell Dragon keeps capped counters on exchange (%s, %i extra summons)",
  async (version, extra, retained, effect) => {
    const myDragon = ref();
    const oppDragon = ref();
    const paimon = ref();
    const c = setup(
      <State dataVersion={version}>
        <Card opp def={FellDragonsAwakening} ref={oppDragon} />
        <DiceCount my count={16} />
        {/* 我方场上3个召唤物，之后护法弃置掉 */}
        <Summon my def={Oz} />
        <Summon my def={Ushi} />
        <Summon my def={BakeKurage} />
        <Support my def={Paimon} ref={paimon} />
        <Card my def={SunyataFlower} />
        <Card my def={FellDragonsAwakening} ref={myDragon} />
        <Card my def={GuardiansOath} />
        <Card my def={InTheNameOfTheExtreme} />
        <Card my def={NarrationFootnotes} />
        <Card my def={NarrationFootnotes} />
        <Card my def={GuardiansOath} />
        <Card my def={GuardiansOath} />
      </State>,
    );
    await c.me.card(SunyataFlower, paimon);
    await c.me.card(GuardiansOath);
    for (let i = 0; i < extra; i++) {
      await c.me.card(NarrationFootnotes);
      await c.me.card(GuardiansOath);
    }
    c.expect(myDragon).toHaveVariable({ supports: 1, summons: 3 + extra });
    c.expect(oppDragon).toHaveVariable({ supports: 0, summons: extra });
    await c.me.card(InTheNameOfTheExtreme);
    c.expect(myDragon).toHaveVariable({ supports: 0, summons: retained });
    c.expect(oppDragon).toHaveVariable({ supports: 1, summons: 3 + extra });
    await c.me.end();
    await c.opp.card(myDragon);
    c.expect($.opp.summon.def(FellDragon)).toHaveVariable({
      usage: 1,
      effect,
    });
  },
);

test("Artful Grapple keeps capped support count only on the stolen Fell Dragon", async () => {
  const stolen = ref();
  const own = ref();
  const [first, second, third, fourth] = Array.from({ length: 4 }, ref);
  const c = setup(
    <State>
      <Character opp active def={Fischl}>
        <Equipment def={Yumkasaurus} />
      </Character>
      <Card opp def={FellDragonsAwakening} ref={own} />
      <DiceCount my count={15} />
      <Support my def={Paimon} ref={first} />
      <Support my def={Paimon} ref={second} />
      <Support my def={Paimon} ref={third} />
      <Support my def={Paimon} ref={fourth} />
      <Card my def={Paimon} />
      <Card my def={Paimon} />
      <Card my def={Paimon} />
      <Card my def={Paimon} />
      <Card my def={FellDragonsAwakening} ref={stolen} />
    </State>,
  );
  for (const target of [first, second, third, fourth]) {
    await c.me.card(Paimon, target);
  }
  await c.me.end();
  await c.opp.skill(ArtfulGrapple);
  // 偷来的是满层，自己的还是原来的数
  c.expect(stolen).toHaveVariable({ supports: 4, summons: 0 });
  c.expect(own).toHaveVariable({ supports: 0, summons: 0 });
  await c.opp.card(stolen);
  c.expect($.opp.summon.def(FellDragon)).toHaveVariable({
    usage: 5,
    effect: 1,
  });
});

// https://github.com/piovium/genius-invokation/issues/1245
test("Fell Dragon drawn from generated cards counts previously disposed supports", async () => {
  const paimon = ref();
  const c = setup(
    // v7.2.0 下此种子使浮游草蕈兽生成「邪龙」的苏醒
    <State dataVersion="v7.2.0" random={68}>
      <Support my def={Paimon} ref={paimon} />
      <Card my def={BrokenSea} />
      <Card my def={Strategize} />
      <Card my pile def={FellDragonsAwakening} />
      <Card my def={CollectibleFloatingDendroFungus} />
    </State>,
  );
  await c.me.card(BrokenSea, paimon);
  await c.me.card(Strategize);
  const dragonQuery = $.my.hand.def(FellDragonsAwakening);
  c.expect(dragonQuery).toHaveVariable({ supports: 1, summons: 0 });
  await c.me.tune(FellDragonsAwakening);

  await c.me.card(CollectibleFloatingDendroFungus);
  c.expect(dragonQuery).toHaveVariable({ supports: 1, summons: 0 });
  await c.me.card(FellDragonsAwakening);
  c.expect($.my.summon.def(FellDragon)).toHaveVariable({ usage: 2, effect: 1 });
});

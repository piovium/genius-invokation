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
  ref,
  setup,
  Card,
  Character,
  CombatStatus,
  Equipment,
  State,
  Status,
  Support,
  $,
} from "#test";
import {
  FlowerOfParadiseLost,
  GamblersEarrings,
  VeteransVisage,
} from "@gi-tcg/data/internal/cards/equipment/artifacts.gts";
import {
  Jahoda,
  PurrloinedTreasureFlask,
  PurrloinedTreasureFlaskElectro,
  PurrloinedTreasureFlaskPyro,
} from "@gi-tcg/data/internal/characters/anemo/jahoda.gts";
import {
  AbyssLectorVioletLightning,
  ElectricRebirth,
} from "@gi-tcg/data/internal/characters/electro/abyss_lector_violet_lightning.gts";
import { PuffPopsInEffect } from "@gi-tcg/data/internal/cards/event/food.gts";
import { FlamesOfWar } from "@gi-tcg/data/internal/cards/event/legend.gts";
import { BondOfLife } from "@gi-tcg/data/internal/commons.gts";
import { Arlecchino, BlooddebtDirective } from "@gi-tcg/data/internal/characters/pyro/arlecchino.gts";
import {
  JadeplumeTerrorshroom,
  RadicalVitalityStatus,
} from "@gi-tcg/data/internal/characters/dendro/jadeplume_terrorshroom.gts";
import { Aura } from "@gi-tcg/typings";
import { test } from "vitest";

test("jahoda: treasure flask triggers Veteran's Visage twice", async () => {
  const target = ref();
  const veteran = ref();
  const c = setup(
    <State>
      <Character opp active ref={target}>
        <Equipment def={VeteransVisage} ref={veteran} />
      </Character>
      <Card opp pile def={PurrloinedTreasureFlask} />
      <Character my active def={Jahoda} />
      <Card my def={PurrloinedTreasureFlask} />
    </State>,
  );

  await c.me.card(PurrloinedTreasureFlask);

  c.expect(target).toHaveVariable({ health: 7 });
  c.expect(veteran).toHaveVariable({ count: 2 });
  c.expect($.opp.hand).toBeCount(1);
});

test("jahoda: treasure flask resolves revival between damage instances", async () => {
  const target = ref();
  const earrings = ref();
  const c = setup(
    <State>
      <Character
        opp
        active
        def={AbyssLectorVioletLightning}
        health={1}
        ref={target}
      >
        <Status def={ElectricRebirth} />
      </Character>
      <Character my active def={Jahoda}>
        <Equipment def={GamblersEarrings} ref={earrings} />
      </Character>
      <Card my def={PurrloinedTreasureFlask} />
    </State>,
  );

  await c.me.card(PurrloinedTreasureFlask);

  c.expect(target).toHaveVariable({ alive: 1, health: 3 });
  c.expect(earrings).toHaveVariable({ usage: 3 });
});

test("treasure flask triggers Gambler's Earrings once when the second hit defeats the target", async () => {
  const target = ref();
  const next = ref();
  const earrings = ref();
  const c = setup(
    <State>
      <Character opp active health={3} ref={target} />
      <Character opp ref={next} />
      <Character my active def={Jahoda}>
        <Equipment def={GamblersEarrings} ref={earrings} />
      </Character>
      <Card my def={PurrloinedTreasureFlask} />
    </State>,
  );

  await c.me.card(PurrloinedTreasureFlask);
  await c.opp.chooseActive(next);

  c.expect(target).toHaveVariable({ alive: 0 });
  c.expect(earrings).toHaveVariable({ usage: 2 });
});

test("treasure flask counts its combined damage twice for Flames of War", async () => {
  const target = ref();
  const flames = ref();
  const c = setup(
    <State>
      <Character opp active ref={target} />
      <Character my active def={Jahoda} />
      <Card my def={PurrloinedTreasureFlask} />
      <Support my def={FlamesOfWar} ref={flames} />
    </State>,
  );

  await c.me.card(PurrloinedTreasureFlask);

  // 10 - 2 - 1
  c.expect(target).toHaveVariable({ health: 7 });
  // 两次伤害均记录为3点
  c.expect(flames).toHaveVariable({ spirit: 6 });
});

test("treasure flask grants Radical Vitality for piercing followed by Electro after a defeat", async () => {
  const active = ref();
  const shroom = ref();
  const vitality = ref();
  const c = setup(
    <State>
      <Character opp def={JadeplumeTerrorshroom} health={10} ref={shroom}>
        <Status def={RadicalVitalityStatus} ref={vitality} />
      </Character>
      <Character opp />
      <Character opp active health={3} aura={Aura.Cryo} ref={active} />
      <Character my active def={Jahoda} />
      <Card my def={PurrloinedTreasureFlaskElectro} />
    </State>,
  );

  // 先穿透，后雷伤
  await c.me.card(PurrloinedTreasureFlaskElectro);

  c.expect(active).toHaveVariable({ alive: 0 });
  c.expect(shroom).toHaveVariable({ health: 8, aura: Aura.Electro });
  // 均记录为元素伤害
  c.expect(vitality).toHaveVariable({ vitality: 2 });
});

test.each([Aura.Hydro, Aura.Cryo])(
  "treasure flask grants Radical Vitality for Overloaded followed by piercing against aura %i",
  async (aura) => {
    const shroom = ref();
    const vitality = ref();
    const next = ref();
    const c = setup(
      <State>
        <Character my active def={Jahoda} />
        <Card my def={PurrloinedTreasureFlaskElectro} />
        <Character
          opp
          active
          def={JadeplumeTerrorshroom}
          health={10}
          aura={Aura.Pyro}
          ref={shroom}
        >
          <Status def={RadicalVitalityStatus} ref={vitality} />
        </Character>
        <Character opp aura={aura} ref={next} />
      </State>,
    );

    // 先雷伤，后穿透
    await c.me.card(PurrloinedTreasureFlaskElectro);

    c.expect($.opp.active).toBe(next);
    c.expect(next).toHaveVariable({ health: 8, aura: Aura.None });
    c.expect(shroom).toHaveVariable({ health: 5 });
    // 均记录为元素伤害
    c.expect(vitality).toHaveVariable({ vitality: 2 });
  },
);

test("treasure flask triggers Blooddebt Directive on the new active character before piercing the previous one", async () => {
  const c = setup(
    <State>
      <Character opp active aura={Aura.Pyro} />
      <Character opp aura={Aura.Hydro} />
      <Character opp />
      <CombatStatus opp def={BlooddebtDirective} usage={2} />
      <Character my active def={Jahoda} />
      <Character my def={Arlecchino} />
      <Card my def={PurrloinedTreasureFlaskElectro} />
    </State>,
  );

  await c.me.card(PurrloinedTreasureFlaskElectro);

  c.expect($.typeStatus.def(BondOfLife).at($.opp.active)).toBeExist();
  c.expect($.typeStatus.def(BondOfLife).at($.opp.standby)).toBeCount(1);
});

test.each([
  { aura: Aura.Dendro, health: 6, finalAura: Aura.Pyro },
  { aura: Aura.CryoDendro, health: 4, finalAura: Aura.None },
])(
  "treasure flask grants two Flower of Paradise Lost crystals against aura $aura",
  async ({ aura, health, finalAura }) => {
    const flower = ref();
    const target = ref();
    const c = setup(
      <State>
        <Character my active def={Jahoda}>
          <Equipment def={FlowerOfParadiseLost} ref={flower} />
        </Character>
        <Card my def={PurrloinedTreasureFlaskPyro} />
        <Character opp active aura={aura} ref={target} />
      </State>,
    );

    c.expect(flower).toHaveVariable({ crystal: 0 });
    // 先燃烧，后无反应 / 先融化，后燃烧
    await c.me.card(PurrloinedTreasureFlaskPyro);

    c.expect(target).toHaveVariable({ health, aura: finalAura });
    // 两次均视为草元素反应伤害
    c.expect(flower).toHaveVariable({ crystal: 2 });
  },
);

test("transforming Jahoda's treasure flask does not trigger Puff Pops", async () => {
  const jahoda = ref();
  const puffPops = ref();
  const flask = ref();
  const c = setup(
    <State>
      <Character my active />
      <Character my def={Jahoda} health={8} ref={jahoda}>
        <Status def={PuffPopsInEffect} ref={puffPops} />
      </Character>
      <Card my def={PurrloinedTreasureFlask} ref={flask} />
      <Character opp active aura={Aura.Pyro} />
    </State>,
  );

  await c.me.switch(jahoda);

  c.expect(flask).toBeDefinition(PurrloinedTreasureFlaskPyro);
  c.expect(jahoda).toHaveVariable({ health: 8 });
  c.expect(puffPops).toHaveVariable({ usage: 3 });
});

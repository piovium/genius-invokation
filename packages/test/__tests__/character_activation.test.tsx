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

import { $, Card, Character, State, ref, setup } from "#test";
import { TeyvatFriedEgg } from "@gi-tcg/data/internal/cards/event/food.gts";
import {
  CryoCrystalCore,
  CryoHypostasis,
} from "@gi-tcg/data/internal/characters/cryo/cryo_hypostasis.gts";
import {
  AuraOfMajesty,
  Azhdaha,
  AzhdahaCryo,
  StoneFacetsElementalAbsorption,
} from "@gi-tcg/data/internal/characters/geo/azhdaha.gts";
import {
  RangedStance,
  Tartaglia,
} from "@gi-tcg/data/internal/characters/hydro/tartaglia.gts";
import { Aura } from "@gi-tcg/typings";
import { test } from "vitest";

test("reviving Tartaglia restores his ranged stance", async () => {
  const tartaglia = ref();
  const c = setup(
    <State>
      <Character my active />
      <Character my def={Tartaglia} ref={tartaglia} alive={0} health={0} />
      <Character opp active def={Tartaglia} />
      <Card my def={TeyvatFriedEgg} />
    </State>,
  );

  await c.me.card(TeyvatFriedEgg, tartaglia);
  c.expect(tartaglia).toHaveVariable({ alive: 1, health: 1 });
  c.expect($.typeStatus.def(RangedStance).at($.id(tartaglia.id))).toBeUnique();
  c.expect($.opp.def(RangedStance)).toNotExist();
});

test("reviving Cryo Hypostasis does not restore its consumed crystal core", async () => {
  const hypostasis = ref();
  const c = setup(
    <State>
      <Character my active />
      <Character
        my
        def={CryoHypostasis}
        ref={hypostasis}
        alive={0}
        health={0}
        v={{ activatedUsage: 0 }}
      />
      <Character opp active />
      <Card my def={TeyvatFriedEgg} />
    </State>,
  );

  await c.me.card(TeyvatFriedEgg, hypostasis);
  c.expect(hypostasis).toHaveVariable({ alive: 1, health: 1 });
  c.expect($.my.def(CryoCrystalCore)).toNotExist();
});

test("transforming Azhdaha activates the destination definition", async () => {
  const azhdaha = ref();
  const c = setup(
    <State>
      <Character my active def={Azhdaha} ref={azhdaha} />
      <Character opp active aura={Aura.Cryo} />
    </State>,
  );

  await c.me.skill(AuraOfMajesty);
  c.expect(azhdaha).toBeDefinition(AzhdahaCryo);
  c.expect($.my.def(StoneFacetsElementalAbsorption)).toHaveVariable({
    absorbedCount: 1,
  });
});

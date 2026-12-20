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

import { Character, Equipment, ref, setup, State, Status } from "#test";
import {
  JadeplumeTerrorshroom,
  RadicalVitalityStatus,
} from "@gi-tcg/data/internal/characters/dendro/jadeplume_terrorshroom.gts";
import {
  BurningAssault,
  SpiritOfOmenPyroScorpion,
} from "@gi-tcg/data/internal/characters/pyro/eremite_scorching_loremaster.gts";
import { Aura } from "@gi-tcg/typings";
import { test } from "vitest";

test("Jadeplume Terrorshroom won't gain Radical Vitality stack from technique", async () => {
  const vitality = ref();
  const target = ref();
  const c = setup(
    <State>
      <Character my active def={JadeplumeTerrorshroom}>
        <Status def={RadicalVitalityStatus} ref={vitality} />
        <Equipment def={SpiritOfOmenPyroScorpion} />
      </Character>
      <Character opp active ref={target} />
    </State>,
  );

  await c.me.skill(BurningAssault);

  c.expect(target).toHaveVariable({ health: 8, aura: Aura.Pyro });
  c.expect(vitality).toHaveVariable({ vitality: 0 });
});

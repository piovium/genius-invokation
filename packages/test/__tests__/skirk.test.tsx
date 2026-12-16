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
import { StormterrorsLair } from "@gi-tcg/data/internal/cards/support/place.gts";
import {
  HavocRuin,
  Skirk,
} from "@gi-tcg/data/internal/characters/cryo/skirk.gts";
import { expect, test } from "vitest";
test.each([
  { serpentsSubtlety: 2, activeHealth: 8, standbyHealth: 8 },
  { serpentsSubtlety: 7, activeHealth: 3, standbyHealth: 7 },
])(
  "Havoc Ruin consumes $serpentsSubtlety Subtlety without triggering Stormterror's Lair",
  async ({ serpentsSubtlety, activeHealth, standbyHealth }) => {
    const target = ref();
    const c = setup(
      <State>
        <Character my active def={Skirk} v={{ serpentsSubtlety }} />
        <Support my def={StormterrorsLair} />
        <Character opp active ref={target} health={10} />
      </State>,
    );
    await c.stepToNextAction();
    await c.me.skill(HavocRuin);
    expect(c.state.players[0].dice).toHaveLength(5);
    c.expect($.my.active).toHaveVariable({ serpentsSubtlety: 0 });
    c.expect(target).toHaveVariable({ health: activeHealth });
    c.expect($.opp.standby).toHaveVariable({ health: standbyHealth });
  },
);

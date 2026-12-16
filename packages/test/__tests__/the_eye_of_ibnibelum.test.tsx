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

import { $, Card, Character, Equipment, ref, setup, State } from "#test";
import { RecollectionOfDaysPast } from "@gi-tcg/data/internal/cards/equipment/artifacts.gts";
import { Strategize } from "@gi-tcg/data/internal/cards/event/other.gts";
import { TheEyeOfIbnibelum } from "@gi-tcg/data/internal/cards/support/place.gts";
import { describe, expect, test } from "vitest";

describe("The Eye of Ibnibelum", () => {
  test("heals the most injured character by 1 when drawn", async () => {
    const standby = ref();
    const c = setup(
      <State>
        <Character my active health={8} />
        <Character my ref={standby} health={5} />
        <Card my def={Strategize} />
        <Card my pile def={TheEyeOfIbnibelum} />
      </State>,
    );

    await c.me.card(Strategize);

    c.expect($.my.hand).toBeDefinition(TheEyeOfIbnibelum);
    c.expect($.my.active).toHaveVariable({ health: 8 });
    c.expect(standby).toHaveVariable({ health: 6 });
  });

  test("still triggers a 0 HP heal when all characters are at full HP", async () => {
    const artifact = ref();
    const c = setup(
      <State>
        <Character my active>
          <Equipment def={RecollectionOfDaysPast} ref={artifact} />
        </Character>
        <Card my def={Strategize} />
        <Card my pile def={TheEyeOfIbnibelum} />
      </State>,
    );

    await c.me.card(Strategize);

    c.expect($.my.hand).toBeDefinition(TheEyeOfIbnibelum);
    c.expect($.my.active).toHaveVariable({ health: 10 });
    c.expect(artifact).toHaveVariable({ longing: 1 });
  });

  test.each([
    { source: "the opening draw", first: TheEyeOfIbnibelum, swap: [] },
    { source: "the opening mulligan", first: Strategize, swap: [Strategize] },
  ])("does not heal on $source", async ({ first, swap }) => {
    const me = ref();
    const opp = ref();
    const artifact = ref();
    const c = setup(
      <State phase="initHands" config={{ initialHandsCount: 1 }}>
        <Character my ref={me}>
          <Equipment def={RecollectionOfDaysPast} ref={artifact} />
        </Character>
        <Character opp ref={opp} />
        <Card my pile def={first} />
        <Card my pile def={TheEyeOfIbnibelum} />
      </State>,
    );

    await c.stepToNextAction();
    c.expect($.my.hand).toBeDefinition(first);
    await c.me.switchHands(swap);
    await c.opp.switchHands([]);
    await c.me.chooseActive(me);
    await c.opp.chooseActive(opp);

    expect(c.state.phase).toBe("action");
    expect(c.state.roundNumber).toBe(1);
    c.expect($.my.hand).toBeDefinition(TheEyeOfIbnibelum);
    c.expect(artifact).toHaveVariable({ longing: 0 });
  });
});

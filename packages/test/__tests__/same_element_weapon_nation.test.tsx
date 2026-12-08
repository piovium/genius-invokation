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

import { Card, Character, setup, State } from "#test";
import { expect, test } from "vitest";
import {
  EremiteTeatime,
  TheNarzissenkreuzAdventure,
} from "@gi-tcg/data/internal/cards/event/other.gts";
import { Klee } from "@gi-tcg/data/internal/characters/pyro/klee.gts";
import { Xingqiu } from "@gi-tcg/data/internal/characters/hydro/xingqiu.gts";
import { RaidenShogun } from "@gi-tcg/data/internal/characters/electro/raiden_shogun.gts";

test("cards requiring a shared element, weapon or nation cannot be played without one", async () => {
  const c = setup(
    <State>
      <Character my active def={Klee} />
      <Character my def={Xingqiu} />
      <Character my def={RaidenShogun} />
      <Card my def={EremiteTeatime} />
      <Card my def={TheNarzissenkreuzAdventure} />
    </State>,
  );

  await expect(c.me.card(EremiteTeatime)).rejects.toThrow();
  await expect(c.me.card(TheNarzissenkreuzAdventure)).rejects.toThrow();
});

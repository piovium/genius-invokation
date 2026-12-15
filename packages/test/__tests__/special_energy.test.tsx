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

import { $, Character, DiceCount, ref, setup, State, Support } from "#test";
import {
  type Action,
  ActionValidity,
  PbDiceRequirementType,
} from "@gi-tcg/typings";
import { StormterrorsLair } from "@gi-tcg/data/internal/cards/support/place.gts";
import {
  HavocRuin,
  Skirk,
} from "@gi-tcg/data/internal/characters/cryo/skirk.gts";
import {
  CrucibleOfDeathAndLife,
  HourOfBurningSkies,
  Mavuika,
} from "@gi-tcg/data/internal/characters/pyro/mavuika.gts";
import { expect, test } from "vitest";

function isHavocRuin({ action }: Action) {
  return (
    action?.$case === "useSkill" && action.value.skillDefinitionId === HavocRuin
  );
}

test.each([
  { dice: 2, validity: ActionValidity.NO_DICE },
  { dice: 3, validity: ActionValidity.NO_ENERGY },
])("Havoc Ruin with 1 Subtlety and $dice dice", async ({ dice, validity }) => {
  const c = setup(
    <State>
      <Character my active def={Skirk} v={{ serpentsSubtlety: 1 }} />
      <DiceCount my count={dice} />
    </State>,
  );
  await c.stepToNextAction();
  const burst = c.me.listAvailableActions().find(isHavocRuin);
  expect(burst?.validity).toBe(validity);
  expect(burst?.requiredCost).toEqual([
    { type: PbDiceRequirementType.CRYO, count: 3 },
    { type: PbDiceRequirementType.SPECIAL_ENERGY, count: 2 },
  ]);
});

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
    const burst = c.me.listAvailableActions().find(isHavocRuin);
    const health = burst?.preview.find(
      ({ mutation }) =>
        mutation?.$case === "modifyEntityVar" &&
        mutation.value.entityId === target.id &&
        mutation.value.variableName === "health",
    );
    expect(health?.mutation?.value).toMatchObject({
      variableValue: activeHealth,
    });
    await c.me.skill(HavocRuin);
    expect(c.state.players[0].dice).toHaveLength(5);
    c.expect($.my.active).toHaveVariable({ serpentsSubtlety: 0 });
    c.expect(target).toHaveVariable({ health: activeHealth });
    c.expect($.opp.standby).toHaveVariable({ health: standbyHealth });
  },
);

test("Hour of Burning Skies pays 3 Fighting Spirit before consuming the rest", async () => {
  const c = setup(
    <State>
      <Character my active def={Mavuika} v={{ fightingSpirit: 6 }} />
      <Support my def={StormterrorsLair} />
    </State>,
  );
  const spirit: number[] = [];
  c.game.players[0].io.notify = ({ mutation }) => {
    for (const { mutation: change } of mutation) {
      if (
        change?.$case === "modifyEntityVar" &&
        change.value.variableName === "fightingSpirit"
      ) {
        spirit.push(change.value.variableValue);
      }
    }
  };
  await c.me.skill(HourOfBurningSkies);
  expect(spirit).toEqual([3, 0]);
  expect(c.state.players[0].dice).toHaveLength(5);
  c.expect($.opp.active).toHaveVariable({ health: 4 });
  c.expect($.my.typeStatus.def(CrucibleOfDeathAndLife)).toBeUnique();
});

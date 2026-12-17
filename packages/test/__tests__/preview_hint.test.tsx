// Copyright (C) 2026 Piovium Labs
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as
// published by the Free Software Foundation, either version 3 of the
// License, or (at your option) any later version.

import { Card, Character, Equipment, ref, setup, State, Summon } from "#test";
import {
  BlizzardStrayer,
  GamblersEarrings,
} from "@gi-tcg/data/internal/cards/equipment/artifacts.gts";
import {
  Fischl,
  Nightrider,
  Oz,
  PhantasmalNocturne,
} from "@gi-tcg/data/internal/characters/electro/fischl.gts";
import { Guoba } from "@gi-tcg/data/internal/characters/pyro/xiangling.gts";
import { PbPreviewHintType, type PreviewData } from "@gi-tcg/typings";
import { expect, test } from "vitest";

function previewHints(preview?: PreviewData[]) {
  return preview?.flatMap(({ mutation }) =>
    mutation?.$case === "previewHint" ? [mutation.value] : [],
  );
}

test.each([
  [
    "creates Oz",
    Guoba,
    2,
    null,
    [
      [Guoba, 1],
      [Oz, 2],
    ],
  ],
  [
    "cannot create Oz in a full zone",
    Guoba,
    1,
    PbPreviewHintType.SUMMON_ZONE_FULL,
    [[Guoba, 1]],
  ],
  [
    "refreshes Oz even in a full zone",
    Oz,
    1,
    PbPreviewHintType.REFRESH_SUMMON,
    [[Oz, 2]],
  ],
] as const)(
  "Nightrider %s",
  async (_, existing, maxSummonsCount, hint, expected) => {
    const c = setup(
      <State config={{ maxSummonsCount }}>
        <Character my active def={Fischl} />
        <Summon my def={existing} usage={1} />
      </State>,
    );
    await c.stepToNextAction();
    const action = (await c.game.availableActions()).find(
      (a) => a.type === "useSkill" && a.skill.definition.id === Nightrider,
    );
    expect(previewHints(action?.preview)).toEqual(
      hint === null ? [] : [{ who: 0, entityDefinitionId: Oz, type: hint }],
    );

    await c.me.skill(Nightrider);
    expect(
      c.state.players[0].summons.map((s) => [
        s.definition.id,
        s.variables.usage,
      ]),
    ).toEqual(expected);
  },
);

test("artifact replacement depends on the selected character", async () => {
  const equipped = ref();
  const empty = ref();
  const c = setup(
    <State>
      <Character my active ref={equipped}>
        <Equipment def={BlizzardStrayer} />
      </Character>
      <Character my ref={empty} />
      <Card my def={GamblersEarrings} />
    </State>,
  );
  await c.stepToNextAction();
  const actions = (await c.game.availableActions()).filter(
    (a) => a.type === "playCard",
  );
  expect(
    previewHints(actions.find((a) => a.targets[0].id === empty.id)?.preview),
  ).toEqual([]);
  expect(
    previewHints(actions.find((a) => a.targets[0].id === equipped.id)?.preview),
  ).toEqual([
    {
      who: 0,
      entityDefinitionId: BlizzardStrayer,
      type: PbPreviewHintType.REPLACE_EQUIPMENT,
    },
  ]);
  await c.me.card(GamblersEarrings, equipped);
  expect(
    c.state.players[0].characters[0].entities.map((s) => s.definition.id),
  ).toEqual([GamblersEarrings]);
});

test("replaying a talent can both override equipment and refresh a summon", async () => {
  const c = setup(
    <State>
      <Character my active def={Fischl}>
        <Equipment def={PhantasmalNocturne} />
      </Character>
      <Summon my def={Oz} usage={1} />
      <Card my def={PhantasmalNocturne} />
    </State>,
  );
  await c.stepToNextAction();
  const action = (await c.game.availableActions()).find(
    (a) => a.type === "playCard",
  );
  expect(previewHints(action?.preview)).toEqual(
    expect.arrayContaining([
      {
        who: 0,
        entityDefinitionId: PhantasmalNocturne,
        type: PbPreviewHintType.REPLACE_EQUIPMENT,
      },
      {
        who: 0,
        entityDefinitionId: Oz,
        type: PbPreviewHintType.REFRESH_SUMMON,
      },
    ]),
  );
});

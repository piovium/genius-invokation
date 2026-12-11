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
// along with this program.  If not, see <http://www.gnu.org/licenses/>.

import { For, Show, createMemo } from "solid-js";
import { DiceType } from "@gi-tcg/typings";
import { useStateEditorContext } from "../context";
import {
  DICE_OPTIONS,
  EDITABLE_DICE_SET,
  buildTeamPresetDice,
  getDiceLabel,
  type EditableDiceType,
} from "../state/constants";
import { rollRandomDice, setDiceCount, setDicePreset, sortDiceList } from "../state/ops";
import type { PlayerIndex } from "../state/types";
import {
  Button,
  DropdownMenu,
  EmptyState,
  FormRow,
  GroupedSection,
  InspectorHeader,
  NumberStepper,
} from "../ui/Controls";
import { DiceIcon } from "../ui/DiceIcon";

export function DiceInspector(props: { who: PlayerIndex }) {
  const { gameState, updateState, notify, t } = useStateEditorContext();
  const player = () => gameState().players[props.who];
  const maxDice = () => gameState().config.maxDiceCount;
  const sortedDice = createMemo(() => sortDiceList(player().dice));
  const diceCounts = createMemo(() =>
    Map.groupBy(player().dice, (dice) => dice),
  );

  return (
    <div class="space-y-5">
      <InspectorHeader
        title={t("diceInspectorTitle", { who: props.who })}
        subtitle={t("diceInspectorSubtitle", {
          count: player().dice.length,
          max: maxDice(),
        })}
        actions={
          <div class="flex items-center gap-1">
            <Button
              size="sm"
              variant="accentSoft"
              disabled={maxDice() <= 0}
              onClick={() => {
                const who = props.who;
                const limit = maxDice();
                updateState((draft) => {
                  setDicePreset(
                    draft,
                    who,
                    Array.from(
                      { length: Math.min(8, limit) },
                      () => DiceType.Omni,
                    ),
                  );
                });
              }}
            >
              {t("presetOmni8")}
            </Button>
            <DropdownMenu
              items={[
                {
                  label: t("presetTeam8"),
                  disabled: maxDice() <= 0,
                  onClick: () => {
                    const who = props.who;
                    const limit = maxDice();
                    updateState((draft) => {
                      setDicePreset(
                        draft,
                        who,
                        buildTeamPresetDice(draft.players[who], limit, 8),
                      );
                    });
                  },
                },
                {
                  label: t("presetRandom8"),
                  disabled: maxDice() <= 0,
                  onClick: () => {
                    const who = props.who;
                    updateState((draft) => {
                      rollRandomDice(draft, who, 8);
                    });
                  },
                },
                {
                  label: t("clear"),
                  tone: "danger",
                  dividerBefore: true,
                  disabled: player().dice.length === 0,
                  onClick: () => {
                    const who = props.who;
                    updateState((draft) => {
                      draft.players[who].dice = [];
                    });
                    notify(t("toast.clearedDice", { who }), { undoable: true });
                  },
                },
              ]}
            />
          </div>
        }
      />

      <GroupedSection title={t("diceTrayTitle")}>
        <Show
          when={sortedDice().length > 0}
          fallback={<EmptyState title={t("noDice")} />}
        >
          <div class="p-3 flex flex-wrap gap-1.5">
            <For each={sortedDice()}>
              {(diceType) => (
                <button
                  type="button"
                  aria-label={t("removeDieTitle", {
                    label: getDiceLabel(diceType, t),
                  })}
                  title={t("removeDieTitle", {
                    label: getDiceLabel(diceType, t),
                  })}
                  onClick={() => {
                    const who = props.who;
                    const current = diceCounts().get(diceType)?.length ?? 0;
                    updateState((draft) => {
                      if (EDITABLE_DICE_SET.has(diceType)) {
                        setDiceCount(
                          draft,
                          who,
                          diceType as EditableDiceType,
                          current - 1,
                        );
                      }
                    });
                  }}
                  class="p-1 rounded-[7px] hover:bg-[var(--gi-editor-danger-soft)] hover:scale-105 active:scale-95 transition cursor-pointer"
                >
                  <DiceIcon type={diceType} decorative class="w-6 h-6" />
                </button>
              )}
            </For>
          </div>
        </Show>
      </GroupedSection>

      <GroupedSection title={t("diceAdjustTitle")}>
        <div class="gi-dice-adjust-grid">
          <For each={DICE_OPTIONS}>
            {(diceType) => {
              const count = () => diceCounts().get(diceType)?.length ?? 0;
              const remaining = () =>
                Math.max(0, maxDice() - player().dice.length);
              return (
                <FormRow
                  label={
                    <button
                      type="button"
                      disabled={remaining() <= 0}
                      title={t("addDieTitle", { label: getDiceLabel(diceType, t) })}
                      onClick={() => {
                        const who = props.who;
                        const nextCount = count() + 1;
                        updateState(
                          (draft) => setDiceCount(draft, who, diceType, nextCount),
                          { coalesceKey: `dice:${who}:${diceType}` },
                        );
                      }}
                      class="inline-flex items-center gap-2 rounded-[6px] px-1 -mx-1 py-0.5 hover:bg-[var(--gi-editor-control-bg)] disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
                    >
                      <DiceIcon type={diceType} decorative class="w-5 h-5" />
                      <span>{getDiceLabel(diceType, t)}</span>
                    </button>
                  }
                >
                  <NumberStepper
                    ariaLabel={getDiceLabel(diceType, t)}
                    value={count()}
                    min={0}
                    max={count() + remaining()}
                    onChange={(val) => {
                      const who = props.who;
                      updateState(
                        (draft) => setDiceCount(draft, who, diceType, val),
                        { coalesceKey: `dice:${who}:${diceType}` },
                      );
                    }}
                  />
                </FormRow>
              );
            }}
          </For>
        </div>
      </GroupedSection>
    </div>
  );
}

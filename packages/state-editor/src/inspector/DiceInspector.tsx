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
import { getDiceLabel } from "../state/assets";
import {
  DICE_OPTIONS,
  buildTeamPresetDice,
  getDiceLabel as getDiceText,
  getPlayerTeamDiceTypes,
  isEditableDiceType,
} from "../state/constants";
import { getPlayer } from "../state/lookup";
import { sortDiceList } from "../state/rules";
import type { PlayerIndex } from "../state/types";
import { Badge, Button, EmptyState, NumberStepper } from "../ui/Controls";
import { DiceIcon } from "../ui/DiceIcon";
import { GroupedSection, InspectorHeader } from "../ui/Surface";

export function DiceInspector(props: { who: PlayerIndex }) {
  const { gameState, dispatch, locale, t } = useStateEditorContext();
  const player = () => getPlayer(gameState(), props.who);
  const maxDice = () => gameState().config.maxDiceCount;
  const sortedDice = createMemo(() => sortDiceList(player().dice));

  const diceCounts = createMemo(() =>
    Map.groupBy(player().dice, (dice) => dice),
  );
  const teamDiceSet = createMemo(
    () => new Set<number>(getPlayerTeamDiceTypes(player())),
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
          <div class="flex flex-wrap items-center justify-end gap-1.5">
            <Button
              size="sm"
              variant="accentSoft"
              disabled={maxDice() <= 0}
              onClick={() =>
                dispatch({
                  type: "setDice",
                  who: props.who,
                  dice: Array.from(
                    { length: Math.min(8, maxDice()) },
                    () => DiceType.Omni,
                  ),
                })
              }
            >
              {t("presetOmni8")}
            </Button>
            <Button
              size="sm"
              disabled={maxDice() <= 0}
              onClick={() =>
                dispatch({
                  type: "setDice",
                  who: props.who,
                  dice: buildTeamPresetDice(player(), maxDice(), 8),
                })
              }
            >
              {t("presetTeam8")}
            </Button>
            <Button
              size="sm"
              disabled={maxDice() <= 0}
              onClick={() =>
                dispatch({
                  type: "rollRandomDice",
                  who: props.who,
                  count: 8,
                  seed: Math.floor(Math.random() * 0x100000000),
                })
              }
            >
              {t("presetRandom8")}
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={player().dice.length === 0}
              onClick={() => dispatch({ type: "clearDice", who: props.who })}
            >
              {t("clear")}
            </Button>
          </div>
        }
      />

      <GroupedSection
        title={t("diceTrayTitle")}
        description={sortedDice().length > 0 ? t("diceTrayHint") : undefined}
      >
        <Show
          when={sortedDice().length > 0}
          fallback={<EmptyState title={t("noDice")} />}
        >
          <div class="py-1 flex flex-wrap gap-1.5">
            <For each={sortedDice()}>
              {(diceType) => {
                const count = () => diceCounts().get(diceType)?.length ?? 0;
                return (
                  <button
                    type="button"
                    title={t("removeDieTitle", {
                      label: getDiceLabel(diceType, locale()),
                    })}
                    onClick={() => {
                      if (isEditableDiceType(diceType)) {
                        dispatch({
                          type: "setDiceCount",
                          who: props.who,
                          diceType,
                          nextCount: count() - 1,
                        });
                      } else {
                        dispatch({
                          type: "setDice",
                          who: props.who,
                          dice: player().dice.filter(isEditableDiceType),
                        });
                      }
                    }}
                    class="p-1 rounded-[7px] bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-danger-soft)] transition cursor-pointer"
                  >
                    <DiceIcon type={diceType} class="w-7 h-7" />
                  </button>
                );
              }}
            </For>
          </div>
        </Show>
      </GroupedSection>

      <GroupedSection title={t("adjustByElementTitle")}>
        <div class="gi-dice-adjust-grid flex flex-col gap-1">
          <For each={DICE_OPTIONS}>
            {(diceType) => {
              const count = () => diceCounts().get(diceType)?.length ?? 0;
              const remaining = () => maxDice() - player().dice.length;
              const label = () => getDiceText(diceType, t);
              return (
                <div class="py-1.5 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={remaining() <= 0}
                    title={t("addDieTitle", { label: label() })}
                    onClick={() =>
                      dispatch({
                        type: "setDiceCount",
                        who: props.who,
                        diceType,
                        nextCount: count() + 1,
                      })
                    }
                    class="flex items-center gap-2.5 min-w-0 rounded-[7px] px-1.5 py-1 -mx-1.5 hover:bg-[var(--gi-editor-zone-bg)] transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <DiceIcon type={diceType} class="w-6 h-6 shrink-0" />
                    <span class="text-[13px] font-medium text-[var(--gi-editor-text)] truncate">
                      {label()}
                    </span>
                    <Show when={teamDiceSet().has(diceType)}>
                      <Badge tone="accent">{t("teamElementBadge")}</Badge>
                    </Show>
                  </button>

                  <div class="flex items-center gap-2 shrink-0">
                    <NumberStepper
                      ariaLabel={t("diceCountAria", { label: label() })}
                      widthClass="w-12"
                      min={0}
                      max={Math.max(0, count() + remaining())}
                      value={count()}
                      onChange={(nextValue) =>
                        dispatch({
                          type: "setDiceCount",
                          who: props.who,
                          diceType,
                          nextCount: nextValue,
                        })
                      }
                    />
                    <Button
                      size="sm"
                      variant="accentSoft"
                      disabled={remaining() <= 0}
                      onClick={() =>
                        dispatch({
                          type: "fillDiceType",
                          who: props.who,
                          diceType,
                        })
                      }
                    >
                      {t("fill")}
                    </Button>
                  </div>
                </div>
              );
            }}
          </For>
        </div>
      </GroupedSection>
    </div>
  );
}

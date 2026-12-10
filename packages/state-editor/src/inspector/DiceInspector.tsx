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
  getDiceLabel as getDiceText,
  getPlayerTeamDiceTypes,
  type EditableDiceType,
} from "../state/constants";
import {
  addDice,
  rollRandomDice,
  setDiceCount,
  setDicePreset,
} from "../state/mutations";
import { sortDiceList } from "../state/rules";
import type { PlayerIndex } from "../state/types";
import { Badge, Button, EmptyState, NumberStepper } from "../ui/Controls";
import { DiceIcon } from "../ui/DiceIcon";
import { GroupedSection, InspectorHeader } from "../ui/Surface";

export function DiceInspector(props: { who: PlayerIndex }) {
  const { gameState, updateState, t } = useStateEditorContext();
  const player = () => gameState().players[props.who];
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
            <Button
              size="sm"
              disabled={maxDice() <= 0}
              onClick={() => {
                const who = props.who;
                const limit = maxDice();
                updateState((draft) => {
                  setDicePreset(
                    draft,
                    who,
                    buildTeamPresetDice(draft.players[who], limit, 8),
                  );
                });
              }}
            >
              {t("presetTeam8")}
            </Button>
            <Button
              size="sm"
              disabled={maxDice() <= 0}
              onClick={() => {
                const who = props.who;
                updateState((draft) => {
                  rollRandomDice(draft, who, 8);
                });
              }}
            >
              {t("presetRandom8")}
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={player().dice.length === 0}
              onClick={() => {
                const who = props.who;
                updateState((draft) => {
                  draft.players[who].dice = [];
                });
              }}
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
            <For each={sortedDice()} keyed={false}>
              {(diceType) => {
                const count = () => diceCounts().get(diceType())?.length ?? 0;
                return (
                  <button
                    type="button"
                    title={t("removeDieTitle", {
                      label: getDiceText(diceType(), t),
                    })}
                    onClick={() => {
                      const who = props.who;
                      const type = diceType();
                      const nextCount = count() - 1;
                      updateState((draft) => {
                        if (EDITABLE_DICE_SET.has(type)) {
                          setDiceCount(
                            draft,
                            who,
                            type as EditableDiceType,
                            nextCount,
                          );
                        } else {
                          const removeIdx = draft.players[who].dice.indexOf(type);
                          if (removeIdx === -1) {
                            return false;
                          }
                          draft.players[who].dice.splice(removeIdx, 1);
                        }
                      });
                    }}
                    class="p-1 rounded-[7px] bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-danger-soft)] transition cursor-pointer"
                  >
                    <DiceIcon type={diceType()} class="w-7 h-7" />
                  </button>
                );
              }}
            </For>
          </div>
        </Show>
      </GroupedSection>

      <GroupedSection title={t("adjustByElementTitle")}>
        <div class="gi-dice-adjust-grid flex flex-col gap-1">
          <For each={DICE_OPTIONS} keyed={(dice) => dice}>
            {(diceType) => {
              const count = () => diceCounts().get(diceType())?.length ?? 0;
              const remaining = () => maxDice() - player().dice.length;
              const label = () => getDiceText(diceType(), t);
              return (
                <div class="py-1.5 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={remaining() <= 0}
                    title={t("addDieTitle", { label: label() })}
                    onClick={() => {
                      const who = props.who;
                      const type = diceType();
                      const nextCount = count() + 1;
                      updateState((draft) => {
                        setDiceCount(draft, who, type, nextCount);
                      });
                    }}
                    class="flex items-center gap-2.5 min-w-0 rounded-[7px] px-1.5 py-1 -mx-1.5 hover:bg-[var(--gi-editor-zone-bg)] transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <DiceIcon type={diceType()} class="w-6 h-6 shrink-0" />
                    <span class="text-[13px] font-medium text-[var(--gi-editor-text)] truncate">
                      {label()}
                    </span>
                    <Show when={teamDiceSet().has(diceType())}>
                      <Badge tone="accent">{t("teamElementBadge")}</Badge>
                    </Show>
                  </button>

                  <div class="flex items-center gap-2 shrink-0">
                    <NumberStepper
                      ariaLabel={t("diceCountAria", { label: label() })}
                      widthClass="w-12"
                      min={0}
                      max={Math.max(count(), count() + remaining())}
                      value={count()}
                      onChange={(nextValue) => {
                        const who = props.who;
                        const type = diceType();
                        updateState((draft) => {
                          setDiceCount(draft, who, type, nextValue);
                        });
                      }}
                    />
                    <Button
                      size="sm"
                      variant="accentSoft"
                      disabled={remaining() <= 0}
                      onClick={() => {
                        const who = props.who;
                        const type = diceType();
                        updateState((draft) => {
                          const space = Math.max(
                            0,
                            draft.config.maxDiceCount -
                              draft.players[who].dice.length,
                          );
                          if (space > 0) {
                            addDice(
                              draft,
                              who,
                              Array.from({ length: space }, () => type),
                            );
                          }
                        });
                      }}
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

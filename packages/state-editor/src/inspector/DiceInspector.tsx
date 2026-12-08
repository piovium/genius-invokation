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
import { useStateEditorContext } from "../context";
import { getDiceLabel } from "../state/assets";
import { DICE_OPTIONS, getDiceLabel as getDiceText } from "../state/constants";
import { getPlayer } from "../state/lookup";
import { clearDice, fillDiceType, setDiceCount } from "../state/mutations";
import { sortDiceList } from "../state/rules";
import type { PlayerIndex } from "../state/types";
import { Button, EmptyState, NumberStepper } from "../ui/Controls";
import { DiceIcon } from "../ui/DiceIcon";
import { GroupedSection, InspectorHeader } from "../ui/Surface";

export function DiceInspector(props: { who: PlayerIndex }) {
  const { gameState, updateState, locale, t } = useStateEditorContext();
  const player = () => getPlayer(gameState(), props.who);
  const maxDice = () => gameState().config.maxDiceCount;
  const sortedDice = createMemo(() => sortDiceList(player().dice));

  const diceCounts = createMemo(() => {
    const counts = new Map<number, number>();
    for (const dice of player().dice) {
      counts.set(dice, (counts.get(dice) ?? 0) + 1);
    }
    return counts;
  });

  return (
    <div class="space-y-5">
      <InspectorHeader
        title={t("diceInspectorTitle", { who: props.who })}
        subtitle={t("diceInspectorSubtitle", {
          count: player().dice.length,
          max: maxDice(),
        })}
        actions={
          <Button
            size="sm"
            variant="danger"
            disabled={player().dice.length === 0}
            onClick={() => {
              const who = props.who;
              updateState((draft) => clearDice(draft, who));
            }}
          >
            {t("clear")}
          </Button>
        }
      />

      <GroupedSection title={t("diceTrayTitle")}>
        <Show
          when={sortedDice().length > 0}
          fallback={<EmptyState title={t("noDice")} />}
        >
          <div class="py-1 flex flex-wrap gap-1.5">
            <For each={sortedDice()}>
              {(diceType) => {
                const count = () => diceCounts().get(diceType) ?? 0;
                return (
                  <button
                    type="button"
                    title={t("removeDieTitle", {
                      label: getDiceLabel(diceType, locale()),
                    })}
                    onClick={() => {
                      const who = props.who;
                      const nextCount = count() - 1;
                      updateState((draft) =>
                        setDiceCount(draft, who, diceType, nextCount),
                      );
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
        <div class="space-y-1">
          <For each={DICE_OPTIONS}>
            {(diceType) => {
              const count = () => diceCounts().get(diceType) ?? 0;
              const remaining = () => maxDice() - player().dice.length;
              const label = () => getDiceText(diceType, t);
              return (
                <div class="py-1.5 flex items-center justify-between gap-3">
                  <div class="flex items-center gap-2.5 min-w-0">
                    <DiceIcon type={diceType} class="w-6 h-6 shrink-0" />
                    <span class="text-[13px] font-medium text-[var(--gi-editor-text)] truncate">
                      {label()}
                    </span>
                  </div>

                  <div class="flex items-center gap-2 shrink-0">
                    <NumberStepper
                      ariaLabel={t("diceCountAria", { label: label() })}
                      widthClass="w-12"
                      min={0}
                      max={count() + remaining()}
                      value={count()}
                      onChange={(nextValue) => {
                        const who = props.who;
                        updateState((draft) =>
                          setDiceCount(draft, who, diceType, nextValue),
                        );
                      }}
                    />
                    <Button
                      size="sm"
                      variant="accentSoft"
                      disabled={remaining() <= 0}
                      onClick={() => {
                        const who = props.who;
                        updateState((draft) =>
                          fillDiceType(draft, who, diceType),
                        );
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

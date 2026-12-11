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
import type { DiceType } from "@gi-tcg/typings";
import { useStateEditorContext } from "../../context";
import { sortDiceList } from "../../state/rules";
import { IssueBadge } from "../../ui/Controls";
import { DiceIcon } from "../../ui/DiceIcon";

export function DiceRailCard(props: {
  dice: readonly DiceType[];
  max: number;
  isSelected: boolean;
  issueCount?: number;
  onClick: () => void;
}) {
  const { t } = useStateEditorContext();
  const sorted = createMemo(() => sortDiceList(props.dice));
  const maxVisible = 8;

  return (
    <button
      type="button"
      aria-pressed={props.isSelected ? "true" : "false"}
      title={`${t("dice")} ${props.dice.length}/${props.max}`}
      onClick={() => props.onClick()}
      class={[
        "gi-dice-rail flex flex-col items-center justify-between gap-1 rounded-[11px] border px-1.5 py-2 text-center transition-all cursor-pointer min-w-0",
        props.isSelected
          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
          : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
      ]}
    >
      <div class="gi-dice-rail-header flex items-center gap-1 shrink-0">
        <span class="gi-board-zone-title text-[10px] font-semibold text-[var(--gi-editor-text-secondary)] whitespace-nowrap">
          {t("dice")}
        </span>
        <IssueBadge count={props.issueCount} />
      </div>

      <Show
        when={sorted().length > 0}
        fallback={
          <div class="gi-dice-rail-list flex flex-col items-center justify-center gap-1.5 opacity-60">
            <For each={[0, 1, 2]}>
              {() => (
                <span
                  aria-hidden="true"
                  class="gi-dice-empty-socket rounded-full"
                />
              )}
            </For>
          </div>
        }
      >
        <div class="gi-dice-rail-list flex flex-col items-center justify-center">
          <For each={sorted().slice(0, maxVisible)} keyed={false}>
            {(diceType) => (
              <DiceIcon
                type={diceType()}
                class="gi-dice-strip-icon drop-shadow-xs"
              />
            )}
          </For>
          <Show when={sorted().length > maxVisible}>
            <span class="gi-dice-rail-more pt-1 text-[10px] font-semibold text-[var(--gi-editor-text-secondary)] gi-tabular">
              +{sorted().length - maxVisible}
            </span>
          </Show>
        </div>
      </Show>

      <span class="gi-board-meta text-[10px] font-semibold text-[var(--gi-editor-text-secondary)] whitespace-nowrap gi-tabular shrink-0">
        {props.dice.length}/{props.max}
      </span>
    </button>
  );
}

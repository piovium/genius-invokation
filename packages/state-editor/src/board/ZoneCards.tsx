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
import type { JSX } from "@solidjs/web";
import type { EntityState } from "@gi-tcg/core";
import type { DiceType } from "@gi-tcg/typings";
import { useStateEditorContext } from "../context";
import { getImageUrl } from "../state/assets";
import { getDefinitionName } from "../state/catalog";
import { sortDiceList } from "../state/rules";
import { DiceIcon } from "../ui/DiceIcon";

function ZoneShell(props: {
  title: string;
  meta?: string;
  isSelected: boolean;
  onClick: () => void;
  children: JSX.Element;
  class?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => props.onClick()}
      class={[
        "gi-zone-shell w-full flex flex-col rounded-[10px] border p-2.5 text-left transition-all cursor-pointer min-w-0",
        props.isSelected
          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
          : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
        props.class,
      ]}
    >
      <div class="flex items-center justify-between gap-2 w-full min-w-0">
        <span class="gi-board-title text-[12px] font-semibold text-[var(--gi-editor-text)] whitespace-nowrap">
          {props.title}
        </span>
        <Show when={props.meta}>
          <span class="gi-board-meta text-[11px] font-medium text-[var(--gi-editor-text-secondary)] whitespace-nowrap gi-tabular">
            {props.meta}
          </span>
        </Show>
      </div>
      <div class="mt-1.5 w-full min-w-0">{props.children}</div>
    </button>
  );
}

export function EntityGridZoneCard(props: {
  title: string;
  items: readonly EntityState[];
  max: number;
  isSelected: boolean;
  onClick: () => void;
}) {
  const { locale, t } = useStateEditorContext();

  return (
    <ZoneShell
      title={props.title}
      meta={`${props.items.length}/${props.max}`}
      isSelected={props.isSelected}
      onClick={props.onClick}
      class="h-full"
    >
      <Show
        when={props.items.length > 0}
        fallback={
          <div class="py-4 text-center text-[11px] text-[var(--gi-editor-text-tertiary)]">
            {t("empty")}
          </div>
        }
      >
        <div class="gi-zone-entity-grid">
          <For each={props.items}>
            {(item) => {
              const name = () => getDefinitionName(item.definition, locale());
              return (
                <div class="aspect-[28/33] rounded-[6px] overflow-hidden border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)]">
                  <img
                    src={getImageUrl(item.definition, "card")}
                    alt={name()}
                    title={name()}
                    class="w-full h-full object-cover object-center block"
                    loading="lazy"
                  />
                </div>
              );
            }}
          </For>
        </div>
      </Show>
    </ZoneShell>
  );
}

export function CombatStatusZoneCard(props: {
  items: readonly EntityState[];
  isSelected: boolean;
  onClick: () => void;
}) {
  const { locale, t } = useStateEditorContext();
  const display = createMemo(() => {
    if (props.items.length <= 8) {
      return { items: props.items, overflow: 0 };
    }
    return { items: props.items.slice(0, 7), overflow: props.items.length - 7 };
  });

  return (
    <ZoneShell
      title={t("combatStatuses")}
      meta={t("countItems", { count: props.items.length })}
      isSelected={props.isSelected}
      onClick={props.onClick}
    >
      <Show
        when={props.items.length > 0}
        fallback={
          <div class="text-[11px] text-[var(--gi-editor-text-tertiary)]">
            {t("noCombatStatuses")}
          </div>
        }
      >
        <div class="flex flex-wrap items-center gap-1">
          <For each={display().items}>
            {(item) => {
              const name = () => getDefinitionName(item.definition, locale());
              return (
                <img
                  src={getImageUrl(item.definition, "icon")}
                  alt={name()}
                  title={name()}
                  class="gi-status-icon rounded-[5px] object-cover object-center border border-[var(--gi-editor-border)] block"
                  loading="lazy"
                />
              );
            }}
          </For>
          <Show when={display().overflow > 0}>
            <span class="px-1.5 h-5 rounded-[5px] bg-[var(--gi-editor-control-bg)] text-[10px] font-medium text-[var(--gi-editor-text-secondary)] flex items-center gi-tabular">
              +{display().overflow}
            </span>
          </Show>
        </div>
      </Show>
    </ZoneShell>
  );
}

export function HandsZoneCard(props: {
  items: readonly EntityState[];
  max: number;
  isSelected: boolean;
  onClick: () => void;
}) {
  const { locale, t } = useStateEditorContext();

  return (
    <ZoneShell
      title={t("hands")}
      meta={`${props.items.length}/${props.max}`}
      isSelected={props.isSelected}
      onClick={props.onClick}
    >
      <Show
        when={props.items.length > 0}
        fallback={
          <div class="mt-1 text-[11px] text-[var(--gi-editor-text-tertiary)]">
            {t("noHands")}
          </div>
        }
      >
        <div class="mt-1 flex items-center gap-1 overflow-x-auto pb-0.5 gi-editor-scroll">
          <For each={props.items}>
            {(item) => {
              const name = () => getDefinitionName(item.definition, locale());
              return (
                <div class="gi-hand-thumb aspect-[7/12] shrink-0 rounded-[5px] overflow-hidden border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)]">
                  <img
                    src={getImageUrl(item.definition, "card")}
                    alt={name()}
                    title={name()}
                    class="w-full h-full object-cover object-center block"
                    loading="lazy"
                  />
                </div>
              );
            }}
          </For>
        </div>
      </Show>
    </ZoneShell>
  );
}

export function PileZoneCard(props: {
  items: readonly EntityState[];
  max: number;
  isSelected: boolean;
  onClick: () => void;
}) {
  const { locale, t } = useStateEditorContext();
  const display = createMemo(() => {
    if (props.items.length <= 8) {
      return { items: props.items, overflow: 0 };
    }
    return { items: props.items.slice(0, 7), overflow: props.items.length - 7 };
  });

  return (
    <ZoneShell
      title={t("pile")}
      meta={`${props.items.length}/${props.max}`}
      isSelected={props.isSelected}
      onClick={props.onClick}
    >
      <Show
        when={props.items.length > 0}
        fallback={
          <div class="mt-1 text-[11px] text-[var(--gi-editor-text-tertiary)]">
            {t("emptyPile")}
          </div>
        }
      >
        <div class="mt-1 flex items-center gap-1 overflow-x-auto pb-0.5 gi-editor-scroll">
          <For each={display().items}>
            {(item) => {
              const name = () => getDefinitionName(item.definition, locale());
              return (
                <div class="gi-pile-thumb aspect-[7/12] shrink-0 rounded-[4px] overflow-hidden border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)]">
                  <img
                    src={getImageUrl(item.definition, "card")}
                    alt={name()}
                    title={name()}
                    class="w-full h-full object-cover object-center block"
                    loading="lazy"
                  />
                </div>
              );
            }}
          </For>
          <Show when={display().overflow > 0}>
            <span class="px-1.5 py-0.5 rounded-[4px] bg-[var(--gi-editor-control-bg)] text-[10px] font-medium text-[var(--gi-editor-text-secondary)] gi-tabular">
              +{display().overflow}
            </span>
          </Show>
        </div>
      </Show>
    </ZoneShell>
  );
}

export function DiceStripCard(props: {
  dice: readonly DiceType[];
  max: number;
  isSelected: boolean;
  onClick: () => void;
}) {
  const { t } = useStateEditorContext();
  const sorted = createMemo(() => sortDiceList(props.dice));

  return (
    <button
      type="button"
      onClick={() => props.onClick()}
      class={[
        "flex items-center gap-2 rounded-[8px] border px-2.5 py-1.5 text-left transition-all cursor-pointer min-w-0 max-w-full",
        props.isSelected
          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
          : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
      ]}
    >
      <span class="gi-board-title text-[12px] font-semibold text-[var(--gi-editor-text)] whitespace-nowrap">
        {t("dice")}
      </span>
      <Show when={sorted().length > 0}>
        <div class="flex items-center -space-x-1 overflow-hidden">
          <For each={sorted().slice(0, 10)}>
            {(diceType) => (
              <DiceIcon type={diceType} class="gi-dice-strip-icon" />
            )}
          </For>
          <Show when={sorted().length > 10}>
            <span class="pl-1.5 text-[10px] font-medium text-[var(--gi-editor-text-secondary)] gi-tabular">
              +{sorted().length - 10}
            </span>
          </Show>
        </div>
      </Show>
      <span class="gi-board-meta text-[11px] font-medium text-[var(--gi-editor-text-secondary)] whitespace-nowrap gi-tabular">
        {props.dice.length}/{props.max}
      </span>
    </button>
  );
}

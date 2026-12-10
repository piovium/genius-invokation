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

import { For, Show, children, createMemo } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { EntityState } from "@gi-tcg/core";
import type { DiceType } from "@gi-tcg/typings";
import { useStateEditorContext } from "../context";
import { getImageUrl } from "../state/assets";
import { getDefinitionName } from "../state/catalog";
import { sortDiceList } from "../state/rules";
import type {
  EditorDragItem,
  EntityListTarget,
  PlayerIndex,
} from "../state/types";
import { IssueBadge } from "../ui/Controls";
import { DiceIcon } from "../ui/DiceIcon";
import { createZoneDropHandlers } from "../ui/dnd";

function startEntityDrag(
  event: DragEvent,
  setDragItem: (item: EditorDragItem | null) => void,
  target: EntityListTarget,
  index: number,
  entityId: number,
) {
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(entityId));
  }
  setDragItem({
    kind: "entity",
    target,
    index,
    entityId,
  });
}

function isDraggingEntity(
  active: EditorDragItem | null,
  entityId: number,
): boolean {
  return Boolean(
    active && active.kind === "entity" && active.entityId === entityId,
  );
}

function getEntityCounterValue(entity: EntityState): number | undefined {
  const varName = entity.definition.visibleVarName;
  return varName ? entity.variables[varName] : undefined;
}

function ZoneShell(props: {
  title: string;
  meta?: string;
  issueCount?: number;
  headerAction?: JSX.Element;
  isSelected: boolean;
  onClick: () => void;
  canAcceptDrop?: (item: EditorDragItem) => boolean;
  onDropItem?: (item: EditorDragItem) => void;
  children: JSX.Element;
  class?: string;
}) {
  const { dragItem, setDragItem } = useStateEditorContext();
  const resolvedHeaderAction = children(() => props.headerAction);
  const drop = createZoneDropHandlers({
    dragItem,
    setDragItem,
    canAccept: (item) => Boolean(props.canAcceptDrop?.(item)),
    onDrop: (item) => props.onDropItem?.(item),
  });

  return (
    <div
      onDragEnter={drop.onDragEnter}
      onDragOver={drop.onDragOver}
      onDragLeave={drop.onDragLeave}
      onDrop={drop.onDrop}
      class={[
        "gi-zone-shell w-full flex flex-col rounded-[10px] border text-left transition-all min-w-0",
        props.isSelected
          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
          : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
        drop.dropClass(),
        props.class,
      ]}
    >
      <div class="flex items-center justify-between gap-2 w-full min-w-0">
        <button
          type="button"
          aria-pressed={props.isSelected ? "true" : "false"}
          onClick={() => props.onClick()}
          class="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer"
        >
          <span class="gi-board-zone-title text-[12px] font-semibold text-[var(--gi-editor-text)] whitespace-nowrap truncate">
            {props.title}
          </span>
          <IssueBadge count={props.issueCount} />
        </button>
        <div class="flex items-center gap-1.5 shrink-0">
          <Show when={resolvedHeaderAction()}>
            {(action) => action()}
          </Show>
          <Show when={props.meta}>
            <span class="gi-board-meta text-[11px] font-medium text-[var(--gi-editor-text-secondary)] whitespace-nowrap gi-tabular">
              {props.meta}
            </span>
          </Show>
        </div>
      </div>
      <div
        onClick={() => props.onClick()}
        class="mt-1.5 w-full min-w-0 cursor-pointer flex-1 flex flex-col justify-center"
      >
        {props.children}
      </div>
    </div>
  );
}

export function EntityGridZoneCard(props: {
  who: PlayerIndex;
  area: "supports" | "summons";
  title: string;
  items: readonly EntityState[];
  max: number;
  isSelected: boolean;
  issueCount?: number;
  onClick: () => void;
  canAcceptDrop?: (item: EditorDragItem) => boolean;
  onDropItem?: (item: EditorDragItem) => void;
}) {
  const { dragItem, setDragItem, locale } = useStateEditorContext();
  const slotCount = () => Math.min(4, Math.max(0, props.max));
  const emptySlots = createMemo(() => {
    const remaining = Math.max(0, slotCount() - props.items.length);
    return Array.from({ length: remaining }, (_, idx) => idx);
  });

  return (
    <ZoneShell
      title={props.title}
      meta={`${props.items.length}/${props.max}`}
      issueCount={props.issueCount}
      isSelected={props.isSelected}
      onClick={props.onClick}
      canAcceptDrop={props.canAcceptDrop}
      onDropItem={props.onDropItem}
      class="h-full"
    >
      <div class="gi-zone-entity-grid">
        <For each={props.items} keyed={(item) => item.id}>
          {(item, index) => {
            const name = () => getDefinitionName(item().definition, locale());
            const counter = () => getEntityCounterValue(item());
            return (
              <div
                draggable="true"
                onDragStart={(event) =>
                  startEntityDrag(
                    event,
                    setDragItem,
                    { kind: "area", who: props.who, area: props.area },
                    index(),
                    item().id,
                  )
                }
                onDragEnd={() => setDragItem(null)}
                class={[
                  "relative aspect-[28/33] rounded-[7px] overflow-hidden border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] cursor-grab active:cursor-grabbing transition-opacity",
                  isDraggingEntity(dragItem(), item().id) ? "gi-dragging" : "",
                ]}
              >
                <img
                  src={getImageUrl(item().definition, "card")}
                  alt={name()}
                  title={name()}
                  draggable="false"
                  class="w-full h-full object-cover object-center block"
                  loading="lazy"
                />
                <Show when={typeof counter() === "number"}>
                  <span class="gi-entity-counter gi-entity-counter-lg">
                    {counter()}
                  </span>
                </Show>
              </div>
            );
          }}
        </For>
        <For each={emptySlots()} keyed={(idx) => idx}>
          {() => (
            <div
              aria-hidden="true"
              class="gi-zone-empty-slot aspect-[28/33] rounded-[7px]"
            />
          )}
        </For>
      </div>
    </ZoneShell>
  );
}

export function CombatStatusZoneCard(props: {
  who: PlayerIndex;
  items: readonly EntityState[];
  isSelected: boolean;
  issueCount?: number;
  onClick: () => void;
  canAcceptDrop?: (item: EditorDragItem) => boolean;
  onDropItem?: (item: EditorDragItem) => void;
}) {
  const { dragItem, setDragItem, locale, t } = useStateEditorContext();
  const drop = createZoneDropHandlers({
    dragItem,
    setDragItem,
    canAccept: (item) => Boolean(props.canAcceptDrop?.(item)),
    onDrop: (item) => props.onDropItem?.(item),
  });
  const display = createMemo(() => {
    if (props.items.length <= 8) {
      return { items: props.items, overflow: 0 };
    }
    return { items: props.items.slice(0, 7), overflow: props.items.length - 7 };
  });

  return (
    <div
      onDragEnter={drop.onDragEnter}
      onDragOver={drop.onDragOver}
      onDragLeave={drop.onDragLeave}
      onDrop={drop.onDrop}
      class={[
        "gi-zone-shell w-full flex items-center justify-between gap-2.5 rounded-[10px] border text-left transition-all min-w-0",
        props.isSelected
          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
          : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
        drop.dropClass(),
      ]}
    >
      <button
        type="button"
        aria-pressed={props.isSelected ? "true" : "false"}
        onClick={() => props.onClick()}
        class="flex items-center gap-1.5 shrink-0 cursor-pointer"
      >
        <span class="gi-board-zone-title text-[12px] font-semibold text-[var(--gi-editor-text)] whitespace-nowrap">
          {t("combatStatuses")}
        </span>
        <IssueBadge count={props.issueCount} />
      </button>

      <div
        onClick={() => props.onClick()}
        class="flex-1 min-w-0 flex items-center gap-1.5 overflow-hidden cursor-pointer"
      >
        <Show
          when={props.items.length > 0}
          fallback={
            <span class="text-[11px] text-[var(--gi-editor-text-tertiary)] truncate">
              {t("noCombatStatuses")}
            </span>
          }
        >
          <For each={display().items} keyed={(item) => item.id}>
            {(item, index) => {
              const name = () => getDefinitionName(item().definition, locale());
              const counter = () => getEntityCounterValue(item());
              return (
                <div
                  draggable="true"
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onClick();
                  }}
                  onDragStart={(event) =>
                    startEntityDrag(
                      event,
                      setDragItem,
                      { kind: "area", who: props.who, area: "combatStatuses" },
                      index(),
                      item().id,
                    )
                  }
                  onDragEnd={() => setDragItem(null)}
                  class={[
                    "relative shrink-0 cursor-grab active:cursor-grabbing transition-opacity",
                    isDraggingEntity(dragItem(), item().id) ? "gi-dragging" : "",
                  ]}
                >
                  <img
                    src={getImageUrl(item().definition, "icon")}
                    alt={name()}
                    title={name()}
                    draggable="false"
                    class="gi-status-icon rounded-[5px] object-cover object-center border border-[var(--gi-editor-border)] block"
                    loading="lazy"
                  />
                  <Show when={typeof counter() === "number"}>
                    <span class="gi-entity-counter">{counter()}</span>
                  </Show>
                </div>
              );
            }}
          </For>
          <Show when={display().overflow > 0}>
            <span class="px-1.5 h-5 shrink-0 rounded-[5px] bg-[var(--gi-editor-control-bg)] text-[10px] font-medium text-[var(--gi-editor-text-secondary)] flex items-center gi-tabular">
              +{display().overflow}
            </span>
          </Show>
        </Show>
      </div>

      <span class="gi-board-meta text-[11px] font-medium text-[var(--gi-editor-text-secondary)] whitespace-nowrap shrink-0 gi-tabular">
        {t("countItems", { count: props.items.length })}
      </span>
    </div>
  );
}

export function HandsZoneCard(props: {
  who: PlayerIndex;
  items: readonly EntityState[];
  max: number;
  isSelected: boolean;
  issueCount?: number;
  onClick: () => void;
  canAcceptDrop?: (item: EditorDragItem) => boolean;
  onDropItem?: (item: EditorDragItem) => void;
}) {
  const { dragItem, setDragItem, locale, t } = useStateEditorContext();

  return (
    <ZoneShell
      title={t("hands")}
      meta={`${props.items.length}/${props.max}`}
      issueCount={props.issueCount}
      isSelected={props.isSelected}
      onClick={props.onClick}
      canAcceptDrop={props.canAcceptDrop}
      onDropItem={props.onDropItem}
    >
      <Show
        when={props.items.length > 0}
        fallback={
          <div class="gi-hand-strip-height flex items-center text-[11px] text-[var(--gi-editor-text-tertiary)]">
            {t("noHands")}
          </div>
        }
      >
        <div
          class={[
            "gi-hand-strip-height flex items-center overflow-x-auto pb-0.5 pt-1 gi-editor-scroll",
            props.items.length > 5 ? "gi-hand-fan-dense" : "gap-1",
          ]}
        >
          <For each={props.items} keyed={(item) => item.id}>
            {(item, index) => {
              const name = () => getDefinitionName(item().definition, locale());
              return (
                <div
                  draggable="true"
                  onDragStart={(event) =>
                    startEntityDrag(
                      event,
                      setDragItem,
                      { kind: "collection", who: props.who, area: "hands" },
                      index(),
                      item().id,
                    )
                  }
                  onDragEnd={() => setDragItem(null)}
                  class={[
                    "gi-hand-thumb aspect-[7/12] shrink-0 rounded-[5px] overflow-hidden border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] cursor-grab active:cursor-grabbing",
                    isDraggingEntity(dragItem(), item().id) ? "gi-dragging" : "",
                  ]}
                >
                  <img
                    src={getImageUrl(item().definition, "card")}
                    alt={name()}
                    title={name()}
                    draggable="false"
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
  who: PlayerIndex;
  items: readonly EntityState[];
  max: number;
  canDrawOne?: boolean;
  onDrawOne?: () => void;
  isSelected: boolean;
  issueCount?: number;
  onClick: () => void;
  canAcceptDrop?: (item: EditorDragItem) => boolean;
  onDropItem?: (item: EditorDragItem) => void;
}) {
  const { dragItem, setDragItem, locale, t } = useStateEditorContext();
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
      issueCount={props.issueCount}
      headerAction={
        <Show when={props.canDrawOne && props.onDrawOne}>
          <button
            type="button"
            title={t("board.quickDrawOneTitle")}
            onClick={(event) => {
              event.stopPropagation();
              props.onDrawOne?.();
            }}
            class="px-1.5 py-0.5 rounded-[5px] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] text-[10px] font-semibold leading-none hover:opacity-85 transition cursor-pointer"
          >
            {t("board.quickDrawOne")}
          </button>
        </Show>
      }
      isSelected={props.isSelected}
      onClick={props.onClick}
      canAcceptDrop={props.canAcceptDrop}
      onDropItem={props.onDropItem}
    >
      <Show
        when={props.items.length > 0}
        fallback={
          <div class="gi-pile-strip-height flex items-center text-[11px] text-[var(--gi-editor-text-tertiary)]">
            {t("emptyPile")}
          </div>
        }
      >
        <div class="gi-pile-strip-height flex items-center gap-1 overflow-x-auto pb-0.5 gi-editor-scroll">
          <For each={display().items} keyed={(item) => item.id}>
            {(item, index) => {
              const name = () => getDefinitionName(item().definition, locale());
              return (
                <div
                  draggable="true"
                  onDragStart={(event) =>
                    startEntityDrag(
                      event,
                      setDragItem,
                      { kind: "collection", who: props.who, area: "pile" },
                      index(),
                      item().id,
                    )
                  }
                  onDragEnd={() => setDragItem(null)}
                  class={[
                    "gi-pile-thumb aspect-[7/12] shrink-0 rounded-[4px] overflow-hidden border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] cursor-grab active:cursor-grabbing",
                    index() === 0 && props.items.length > 1
                      ? "gi-pile-top-stack"
                      : "",
                    isDraggingEntity(dragItem(), item().id) ? "gi-dragging" : "",
                  ]}
                >
                  <img
                    src={getImageUrl(item().definition, "card")}
                    alt={name()}
                    title={name()}
                    draggable="false"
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
  issueCount?: number;
  onClick: () => void;
}) {
  const { t } = useStateEditorContext();
  const sorted = createMemo(() => sortDiceList(props.dice));

  return (
    <button
      type="button"
      aria-pressed={props.isSelected ? "true" : "false"}
      onClick={() => props.onClick()}
      class={[
        "flex items-center gap-2 rounded-[8px] border px-2.5 py-1.5 text-left transition-all cursor-pointer min-w-0 max-w-full",
        props.isSelected
          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
          : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
      ]}
    >
      <span class="gi-board-zone-title text-[12px] font-semibold text-[var(--gi-editor-text)] whitespace-nowrap">
        {t("dice")}
      </span>
      <IssueBadge count={props.issueCount} />
      <Show when={sorted().length > 0}>
        <div class="flex items-center -space-x-1 overflow-hidden">
          <For each={sorted().slice(0, 10)} keyed={false}>
            {(diceType) => (
              <DiceIcon type={diceType()} class="gi-dice-strip-icon" />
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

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
import { EntityDetailModal } from "../inspector/modals/EntityDetailModal";
import { getImageUrl } from "../state/assets";
import { getDefinitionName } from "../state/catalog";
import { getEntityCounterValue } from "../state/lookup";
import { moveEntity } from "../state/mutations";
import { computeReorderDelta, sortDiceList } from "../state/rules";
import type {
  EditorDragItem,
  EditorEntityArea,
  EntityListTarget,
  PlayerIndex,
} from "../state/types";
import { IssueBadge } from "../ui/Controls";
import { DiceIcon } from "../ui/DiceIcon";
import {
  applyCardDragImage,
  createInlineReorderHandlers,
  createZoneDropHandlers,
} from "../ui/dnd";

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
  applyCardDragImage(event, event.currentTarget as HTMLElement | null);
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

function isSameAreaDrag(
  item: EditorDragItem,
  who: PlayerIndex,
  area: "supports" | "summons" | "combatStatuses" | "hands",
  targetIndex: number,
): boolean {
  if (item.kind !== "entity" || item.index === targetIndex) {
    return false;
  }
  if (area === "hands") {
    return (
      item.target.kind === "collection" &&
      item.target.who === who &&
      item.target.area === "hands"
    );
  }
  return (
    item.target.kind === "area" &&
    item.target.who === who &&
    item.target.area === area
  );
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
        "gi-zone-shell w-full flex flex-col rounded-[11px] border text-left transition-all min-w-0",
        props.isSelected
          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
          : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
        drop.dropClass(),
        props.class,
      ]}
    >
      <div class="flex items-center justify-between gap-1.5 w-full min-w-0">
        <button
          type="button"
          aria-pressed={props.isSelected ? "true" : "false"}
          onClick={() => props.onClick()}
          class="gi-zone-trigger flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer"
        >
          <span class="gi-board-zone-title text-[11px] font-semibold text-[var(--gi-editor-text)] whitespace-nowrap truncate">
            {props.title}
          </span>
          <IssueBadge count={props.issueCount} />
        </button>
        <div class="flex items-center gap-1 shrink-0">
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
  const { updateState, dragItem, setDragItem, openModal, locale, t } =
    useStateEditorContext();
  const slotCount = () => Math.min(4, Math.max(0, props.max));
  const emptySlots = createMemo(() => {
    const remaining = Math.max(0, slotCount() - props.items.length);
    return Array.from({ length: remaining }, (_, idx) => idx);
  });

  const inspectEntity = (entityId: number, area: EditorEntityArea) => {
    openModal(() => <EntityDetailModal area={area} entityId={entityId} />);
  };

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
      <div class="gi-zone-entity-grid mx-auto w-full">
        <For each={props.items} keyed={(item) => item.id}>
          {(item, index) => {
            const name = () => getDefinitionName(item().definition, locale());
            const counter = () => getEntityCounterValue(item());
            const reorder = createInlineReorderHandlers({
              dragItem,
              setDragItem,
              canAccept: (drag) =>
                isSameAreaDrag(drag, props.who, props.area, index()),
              onDrop: (drag, position) => {
                if (drag.kind !== "entity") {
                  return;
                }
                const delta = computeReorderDelta(
                  drag.index,
                  index(),
                  position,
                );
                if (delta !== 0) {
                  const target = {
                    kind: "area",
                    who: props.who,
                    area: props.area,
                  } as const;
                  updateState((draft) => {
                    moveEntity(
                      draft,
                      target,
                      drag.index,
                      target,
                      drag.index + delta,
                    );
                  });
                }
              },
            });
            return (
              <div
                draggable="true"
                title={t("board.dblClickInspect", { name: name() })}
                onDblClick={(event) => {
                  event.stopPropagation();
                  inspectEntity(item().id, props.area);
                }}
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
                onDragEnter={reorder.onDragEnter}
                onDragOver={reorder.onDragOver}
                onDragLeave={reorder.onDragLeave}
                onDrop={reorder.onDrop}
                class={[
                  "gi-board-card relative aspect-[28/33] rounded-[7px] overflow-hidden border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-subtle)] cursor-grab active:cursor-grabbing transition-[opacity,transform,box-shadow] duration-150",
                  isDraggingEntity(dragItem(), item().id) ? "gi-dragging" : "",
                  reorder.insertClass(),
                ]}
              >
                <img
                  src={getImageUrl(item().definition, "card")}
                  alt={name()}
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
  const { updateState, dragItem, setDragItem, openModal, locale, t } =
    useStateEditorContext();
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
        "gi-zone-shell gi-combat-status-strip w-full flex items-center justify-between gap-2 rounded-[10px] border text-left transition-all min-w-0",
        props.isSelected
          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
          : props.items.length > 0
            ? "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]"
            : "border-transparent bg-transparent hover:bg-[var(--gi-editor-zone-bg)]",
        drop.dropClass(),
      ]}
    >
      <button
        type="button"
        aria-pressed={props.isSelected ? "true" : "false"}
        onClick={() => props.onClick()}
        class="gi-zone-trigger flex items-center gap-1.5 shrink-0 cursor-pointer"
      >
        <span
          class={[
            "gi-board-zone-title text-[11px] font-semibold whitespace-nowrap",
            props.items.length > 0
              ? "text-[var(--gi-editor-text)]"
              : "text-[var(--gi-editor-text-tertiary)]",
          ]}
        >
          {t("combatStatuses")}
        </span>
        <IssueBadge count={props.issueCount} />
      </button>

      <div
        onClick={() => props.onClick()}
        class="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-clip py-0.5 -my-0.5 cursor-pointer"
      >
        <Show when={props.items.length > 0}>
          <For each={display().items} keyed={(item) => item.id}>
            {(item, index) => {
              const name = () => getDefinitionName(item().definition, locale());
              const counter = () => getEntityCounterValue(item());
              const reorder = createInlineReorderHandlers({
                dragItem,
                setDragItem,
                canAccept: (drag) =>
                  isSameAreaDrag(drag, props.who, "combatStatuses", index()),
                onDrop: (drag, position) => {
                  if (drag.kind !== "entity") {
                    return;
                  }
                  const delta = computeReorderDelta(
                    drag.index,
                    index(),
                    position,
                  );
                  if (delta !== 0) {
                    const target = {
                      kind: "area",
                      who: props.who,
                      area: "combatStatuses",
                    } as const;
                    updateState((draft) => {
                      moveEntity(
                        draft,
                        target,
                        drag.index,
                        target,
                        drag.index + delta,
                      );
                    });
                  }
                },
              });
              return (
                <div
                  draggable="true"
                  title={t("board.dblClickInspect", { name: name() })}
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onClick();
                  }}
                  onDblClick={(event) => {
                    event.stopPropagation();
                    const entityId = item().id;
                    openModal(() => (
                      <EntityDetailModal
                        area="combatStatuses"
                        entityId={entityId}
                      />
                    ));
                  }}
                  onDragStart={(event) =>
                    startEntityDrag(
                      event,
                      setDragItem,
                      {
                        kind: "area",
                        who: props.who,
                        area: "combatStatuses",
                      },
                      index(),
                      item().id,
                    )
                  }
                  onDragEnd={() => setDragItem(null)}
                  onDragEnter={reorder.onDragEnter}
                  onDragOver={reorder.onDragOver}
                  onDragLeave={reorder.onDragLeave}
                  onDrop={reorder.onDrop}
                  class={[
                    "relative shrink-0 cursor-grab active:cursor-grabbing transition-[opacity,transform] hover:scale-110",
                    isDraggingEntity(dragItem(), item().id) ? "gi-dragging" : "",
                    reorder.insertClass(),
                  ]}
                >
                  <img
                    src={getImageUrl(item().definition, "icon")}
                    alt={name()}
                    draggable="false"
                    class="gi-status-icon rounded-[5px] object-cover object-center border border-[var(--gi-editor-border-strong)] block"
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

      <Show when={props.items.length > 0}>
        <span class="gi-board-meta text-[11px] font-medium text-[var(--gi-editor-text-secondary)] whitespace-nowrap shrink-0 gi-tabular">
          {t("countItems", { count: props.items.length })}
        </span>
      </Show>
    </div>
  );
}

export function HandsDockCard(props: {
  who: PlayerIndex;
  mirrored?: boolean;
  items: readonly EntityState[];
  max: number;
  isSelected: boolean;
  issueCount?: number;
  onClick: () => void;
  canAcceptDrop?: (item: EditorDragItem) => boolean;
  onDropItem?: (item: EditorDragItem) => void;
}) {
  const { updateState, dragItem, setDragItem, openModal, locale, t } =
    useStateEditorContext();
  const drop = createZoneDropHandlers({
    dragItem,
    setDragItem,
    canAccept: (item) => Boolean(props.canAcceptDrop?.(item)),
    onDrop: (item) => props.onDropItem?.(item),
  });

  return (
    <div
      onClick={() => props.onClick()}
      onDragEnter={drop.onDragEnter}
      onDragOver={drop.onDragOver}
      onDragLeave={drop.onDragLeave}
      onDrop={drop.onDrop}
      class={[
        "gi-hands-dock relative flex-1 min-w-0 flex items-center gap-2 rounded-[10px] border px-2.5 py-1 transition-all cursor-pointer",
        props.isSelected
          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
          : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
        drop.dropClass(),
      ]}
    >
      <button
        type="button"
        aria-pressed={props.isSelected ? "true" : "false"}
        onClick={(event) => {
          event.stopPropagation();
          props.onClick();
        }}
        class="gi-zone-trigger flex items-center gap-1.5 shrink-0 cursor-pointer text-left"
      >
        <span class="gi-board-zone-title text-[11px] font-semibold text-[var(--gi-editor-text)] whitespace-nowrap">
          {t("hands")}
        </span>
        <IssueBadge count={props.issueCount} />
        <span class="gi-board-meta text-[11px] font-medium text-[var(--gi-editor-text-secondary)] whitespace-nowrap gi-tabular">
          {props.items.length}/{props.max}
        </span>
      </button>

      <Show
        when={props.items.length > 0}
        fallback={
          <div class="gi-hand-strip-height flex-1 min-w-0 flex items-center justify-center">
            <div class="flex items-center -space-x-1.5 opacity-55 pointer-events-none">
              <For each={[0, 1, 2]}>
                {() => (
                  <div
                    aria-hidden="true"
                    class="gi-hand-thumb gi-zone-empty-slot aspect-[7/12] rounded-[5px]"
                  />
                )}
              </For>
            </div>
          </div>
        }
      >
        <div
          class={[
            "gi-hand-strip gi-hand-strip-height flex-1 min-w-0 flex items-center justify-center",
            props.mirrored ? "gi-hand-fan-opp" : "gi-hand-fan-self",
            props.items.length > 4 ? "gi-hand-fan-dense" : "gap-1",
          ]}
        >
          <For each={props.items} keyed={(item) => item.id}>
            {(item, index) => {
              const name = () => getDefinitionName(item().definition, locale());
              const reorder = createInlineReorderHandlers({
                dragItem,
                setDragItem,
                canAccept: (drag) =>
                  isSameAreaDrag(drag, props.who, "hands", index()),
                onDrop: (drag, position) => {
                  if (drag.kind !== "entity") {
                    return;
                  }
                  const delta = computeReorderDelta(
                    drag.index,
                    index(),
                    position,
                  );
                  if (delta !== 0) {
                    const target = {
                      kind: "collection",
                      who: props.who,
                      area: "hands",
                    } as const;
                    updateState((draft) => {
                      moveEntity(
                        draft,
                        target,
                        drag.index,
                        target,
                        drag.index + delta,
                      );
                    });
                  }
                },
              });
              return (
                <div
                  draggable="true"
                  title={t("board.dblClickInspect", { name: name() })}
                  onDblClick={(event) => {
                    event.stopPropagation();
                    const entityId = item().id;
                    openModal(() => (
                      <EntityDetailModal area="hands" entityId={entityId} />
                    ));
                  }}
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
                  onDragEnter={reorder.onDragEnter}
                  onDragOver={reorder.onDragOver}
                  onDragLeave={reorder.onDragLeave}
                  onDrop={reorder.onDrop}
                  class={[
                    "gi-hand-thumb aspect-[7/12] shrink-0 rounded-[5px] overflow-hidden border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-subtle)] cursor-grab active:cursor-grabbing",
                    isDraggingEntity(dragItem(), item().id) ? "gi-dragging" : "",
                    reorder.insertClass(),
                  ]}
                >
                  <img
                    src={getImageUrl(item().definition, "card")}
                    alt={name()}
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
    </div>
  );
}

export function PileStackCard(props: {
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
  const { dragItem, setDragItem, openModal, locale, t } =
    useStateEditorContext();
  const drop = createZoneDropHandlers({
    dragItem,
    setDragItem,
    canAccept: (item) => Boolean(props.canAcceptDrop?.(item)),
    onDrop: (item) => props.onDropItem?.(item),
  });
  const topCard = () => props.items[0] ?? null;

  return (
    <div
      title={`${t("pile")} ${props.items.length}/${props.max}`}
      onClick={() => props.onClick()}
      onDragEnter={drop.onDragEnter}
      onDragOver={drop.onDragOver}
      onDragLeave={drop.onDragLeave}
      onDrop={drop.onDrop}
      class={[
        "gi-pile-dock relative shrink-0 flex items-center gap-2 rounded-[10px] border px-2.5 py-1 transition-all cursor-pointer",
        props.isSelected
          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
          : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
        drop.dropClass(),
      ]}
    >
      <Show
        when={topCard()}
        fallback={
          <div
            aria-hidden="true"
            class="gi-pile-thumb gi-zone-empty-slot aspect-[7/12] shrink-0 rounded-[4px]"
          />
        }
      >
        {(card) => {
          const name = () => getDefinitionName(card().definition, locale());
          return (
            <div
              draggable="true"
              title={t("board.dblClickInspect", { name: name() })}
              onDblClick={(event) => {
                event.stopPropagation();
                const entityId = card().id;
                openModal(() => (
                  <EntityDetailModal area="pile" entityId={entityId} />
                ));
              }}
              onDragStart={(event) =>
                startEntityDrag(
                  event,
                  setDragItem,
                  { kind: "collection", who: props.who, area: "pile" },
                  0,
                  card().id,
                )
              }
              onDragEnd={() => setDragItem(null)}
              class={[
                "gi-pile-thumb aspect-[7/12] shrink-0 rounded-[4px] overflow-hidden border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-subtle)] cursor-grab active:cursor-grabbing transition-transform hover:scale-105",
                props.items.length > 1 ? "gi-pile-top-stack" : "",
                isDraggingEntity(dragItem(), card().id) ? "gi-dragging" : "",
              ]}
            >
              <img
                src={getImageUrl(card().definition, "card")}
                alt={name()}
                draggable="false"
                class="w-full h-full object-cover object-center block"
                loading="lazy"
              />
            </div>
          );
        }}
      </Show>

      <div class="flex flex-col items-start gap-0.5 min-w-0">
        <button
          type="button"
          aria-pressed={props.isSelected ? "true" : "false"}
          onClick={(event) => {
            event.stopPropagation();
            props.onClick();
          }}
          class="gi-zone-trigger flex items-center gap-1 cursor-pointer text-left"
        >
          <span class="gi-board-zone-title text-[11px] font-semibold text-[var(--gi-editor-text)] whitespace-nowrap">
            {t("pile")}
          </span>
          <IssueBadge count={props.issueCount} />
        </button>
        <div class="flex items-center gap-1.5">
          <span class="gi-board-meta text-[11px] font-medium text-[var(--gi-editor-text-secondary)] whitespace-nowrap gi-tabular">
            {props.items.length > props.max
              ? `${props.items.length}/${props.max}`
              : props.items.length}
          </span>
          <Show when={props.canDrawOne && props.onDrawOne}>
            <button
              type="button"
              title={t("board.quickDrawOneTitle")}
              onClick={(event) => {
                event.stopPropagation();
                props.onDrawOne?.();
              }}
              class="gi-pile-draw-btn px-1.5 py-0.5 rounded-full bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] text-[10px] font-semibold leading-none hover:opacity-85 cursor-pointer"
            >
              +1
            </button>
          </Show>
        </div>
      </div>
    </div>
  );
}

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
            <span class="pt-1 text-[10px] font-semibold text-[var(--gi-editor-text-secondary)] gi-tabular">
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

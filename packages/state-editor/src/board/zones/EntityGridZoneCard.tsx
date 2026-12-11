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
import type { EntityState } from "@gi-tcg/core";
import { useStateEditorContext } from "../../context";
import { EntityDetailModal } from "../../inspector/modals/EntityDetailModal";
import { getImageUrl } from "../../state/assets";
import { getDefinitionName } from "../../state/catalog";
import { getEntityCounterValue } from "../../state/lookup";
import { moveEntity } from "../../state/mutations";
import { computeReorderDelta } from "../../state/rules";
import type {
  EditorDragItem,
  EditorEntityArea,
  PlayerIndex,
} from "../../state/types";
import { createInlineReorderHandlers } from "../../ui/dnd";
import {
  ZoneShell,
  isDraggingEntity,
  isSameAreaDrag,
  startEntityDrag,
} from "./shared";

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
  const preview = createMemo(() => {
    if (props.items.length <= 4) {
      return { items: props.items, overflow: 0 };
    }
    return { items: props.items.slice(0, 3), overflow: props.items.length - 3 };
  });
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
        <For each={preview().items} keyed={(item) => item.id}>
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
        <Show when={preview().overflow > 0}>
          <div class="aspect-[28/33] rounded-[7px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-control-bg)] text-[11px] font-semibold text-[var(--gi-editor-text-secondary)] flex items-center justify-center gi-tabular">
            +{preview().overflow}
          </div>
        </Show>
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

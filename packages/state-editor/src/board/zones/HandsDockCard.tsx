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

import { For, Show } from "solid-js";
import type { EntityState } from "@gi-tcg/core";
import { useStateEditorContext } from "../../context";
import { EntityDetailModal } from "../../inspector/modals/EntityDetailModal";
import { getImageUrl } from "../../state/assets";
import { getDefinitionName } from "../../state/catalog";
import { moveEntity } from "../../state/mutations";
import { computeReorderDelta } from "../../state/rules";
import type { EditorDragItem, PlayerIndex } from "../../state/types";
import { IssueBadge } from "../../ui/Controls";
import {
  createInlineReorderHandlers,
  createZoneDropHandlers,
} from "../../ui/dnd";
import { isDraggingEntity, isSameAreaDrag, startEntityDrag } from "./shared";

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
    canAccept: (item) => {
      if (
        item.kind === "entity" &&
        item.target.kind === "collection" &&
        item.target.who === props.who &&
        item.target.area === "hands"
      ) {
        return item.index < props.items.length - 1;
      }
      return Boolean(props.canAcceptDrop?.(item));
    },
    onDrop: (item) => {
      if (
        item.kind === "entity" &&
        item.target.kind === "collection" &&
        item.target.who === props.who &&
        item.target.area === "hands"
      ) {
        const who = props.who;
        updateState((draft) => {
          moveEntity(
            draft,
            item.target,
            item.index,
            { kind: "collection", who, area: "hands" },
            props.items.length - 1,
          );
        });
        return;
      }
      props.onDropItem?.(item);
    },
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
            "gi-hand-strip gi-hand-strip-height flex-1 min-w-0 flex items-center",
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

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
import { getEntityCounterValue } from "../../state/lookup";
import { moveEntity } from "../../state/mutations";
import { computeReorderDelta } from "../../state/rules";
import type { EditorDragItem, PlayerIndex } from "../../state/types";
import { IssueBadge } from "../../ui/Controls";
import {
  createInlineReorderHandlers,
  createZoneDropHandlers,
} from "../../ui/dnd";
import { isDraggingEntity, isSameAreaDrag, startEntityDrag } from "./shared";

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
            : "gi-combat-status-empty hover:bg-[var(--gi-editor-zone-hover)]",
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
        class="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto gi-editor-scroll py-0.5 -my-0.5 cursor-pointer"
      >
        <Show when={props.items.length > 0}>
          <For each={props.items} keyed={(item) => item.id}>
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

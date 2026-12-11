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

import { Show, children } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useStateEditorContext } from "../../context";
import type {
  EditorDragItem,
  EntityListTarget,
  PlayerIndex,
} from "../../state/types";
import { IssueBadge } from "../../ui/Controls";
import { applyCardDragImage, createZoneDropHandlers } from "../../ui/dnd";

export function startEntityDrag(
  event: DragEvent,
  setDragItem: (item: EditorDragItem | null) => void,
  target: EntityListTarget,
  index: number,
  entityId: number,
) {
  event.stopPropagation();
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

export function isDraggingEntity(
  active: EditorDragItem | null,
  entityId: number,
): boolean {
  return Boolean(
    active && active.kind === "entity" && active.entityId === entityId,
  );
}

export function isSameAreaDrag(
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

export function ZoneShell(props: {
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

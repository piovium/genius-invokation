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

import { Show } from "solid-js";
import type { EntityState } from "@gi-tcg/core";
import { useStateEditorContext } from "../../context";
import { EntityDetailModal } from "../../inspector/modals/EntityDetailModal";
import { getImageUrl } from "../../state/assets";
import { getDefinitionName } from "../../state/catalog";
import type { EditorDragItem, PlayerIndex } from "../../state/types";
import { IssueBadge } from "../../ui/Controls";
import { createZoneDropHandlers } from "../../ui/dnd";
import { isDraggingEntity, startEntityDrag } from "./shared";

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
                "gi-pile-thumb aspect-[7/12] shrink-0 rounded-[4px] overflow-hidden border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-subtle)] cursor-grab active:cursor-grabbing",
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
              aria-label={t("board.quickDrawOneTitle")}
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

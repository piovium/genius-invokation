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

import {
  For,
  Show,
  children,
  createMemo,
  useContext,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import type { EntityTag, EntityType } from "@gi-tcg/core";
import { StateEditorContext, useEditorTranslator } from "../context";
import {
  formatEntityTypeLabel,
  formatTagLabel,
} from "../i18n";
import type { EditorDragItem } from "../state/types";
import { Badge, ActionMenu } from "./Controls";
import { ChevronRightIcon, GripIcon } from "./Icons";
import {
  applyCardDragImage,
  createInlineReorderHandlers,
  isNoDragTarget,
} from "./dnd";

type RowEntityDefinition = {
  readonly id?: number;
  readonly type: EntityType;
  readonly tags: readonly EntityTag[];
};

export type EntityRowActionTone = "default" | "accent" | "danger";

export interface EntityRowAction {
  readonly label: string;
  readonly icon?: JSX.Element;
  readonly onClick: () => void;
  readonly tone?: EntityRowActionTone;
  readonly disabled?: boolean;
  readonly title?: string;
}

export interface EntityRowProps {
  imageSrc?: string;
  imageMode?: "card" | "zone" | "icon";
  title: JSX.Element;
  subtitle?: JSX.Element;
  runtimeId?: number;
  tags?: readonly string[];
  definition?: RowEntityDefinition;
  actions?: readonly EntityRowAction[];
  menuActions?: readonly EntityRowAction[];
  footerActions?: readonly EntityRowAction[];
  onInspect?: () => void;
  dragItem?: EditorDragItem;
  canAcceptReorder?: (item: EditorDragItem) => boolean;
  onReorderDrop?: (item: EditorDragItem, position: "before" | "after") => void;
}

function matchesDragItem(
  active: EditorDragItem,
  candidate: EditorDragItem,
): boolean {
  if (active.kind !== candidate.kind) {
    return false;
  }
  if (active.kind === "entity" && candidate.kind === "entity") {
    return active.entityId === candidate.entityId;
  }
  if (active.kind === "character" && candidate.kind === "character") {
    return active.who === candidate.who && active.index === candidate.index;
  }
  if (active.kind === "attachment" && candidate.kind === "attachment") {
    return (
      active.entityId === candidate.entityId && active.index === candidate.index
    );
  }
  return false;
}

export function EntityRow(props: EntityRowProps) {
  const editorCtx = useContext(StateEditorContext);
  const t = useEditorTranslator();
  const reorder = createInlineReorderHandlers({
    dragItem: () => editorCtx?.dragItem() ?? null,
    setDragItem: (item) => editorCtx?.setDragItem(item),
    canAccept: (item) => Boolean(props.canAcceptReorder?.(item)),
    onDrop: (item, position) => props.onReorderDrop?.(item, position),
    axis: "vertical",
  });

  const isDraggingSelf = () => {
    const active = editorCtx?.dragItem() ?? null;
    return Boolean(
      active && props.dragItem && matchesDragItem(active, props.dragItem),
    );
  };

  const metaSummary = createMemo(() => {
    const def = props.definition;
    const idParts = [
      typeof props.runtimeId === "number" ? `#${props.runtimeId}` : "",
      typeof def?.id === "number" ? `Def ${def.id}` : "",
    ].filter((part) => part !== "");
    const defLabels = def
      ? [
          formatEntityTypeLabel(def.type, t),
          ...def.tags.map((tag) => formatTagLabel(tag, t)),
        ].filter((label) => label.trim() !== "")
      : [];
    const labels = [...idParts, ...defLabels];
    return labels.length > 0 ? labels.join(" · ") : undefined;
  });

  const resolvedSubtitle = children(() => props.subtitle);
  const subtitleContent = createMemo(() => resolvedSubtitle() ?? metaSummary());

  const dynamicTags = () => props.tags ?? [];

  const actionToneClass = (tone: EntityRowActionTone | undefined) => {
    switch (tone) {
      case "accent":
        return "bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] hover:opacity-85";
      case "danger":
        return "bg-[var(--gi-editor-danger-soft)] text-[var(--gi-editor-danger-text)] hover:opacity-85";
      default:
        return "bg-[var(--gi-editor-control-bg)] text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-control-hover)] hover:text-[var(--gi-editor-text)]";
    }
  };

  return (
    <div
      draggable={props.dragItem ? "true" : undefined}
      onDragStart={(event) => {
        if (
          !props.dragItem ||
          !editorCtx ||
          isNoDragTarget(event.target)
        ) {
          event.preventDefault();
          return;
        }
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", props.dragItem.kind);
        }
        applyCardDragImage(event, event.currentTarget);
        editorCtx.setDragItem(props.dragItem);
      }}
      onDragEnd={() => {
        editorCtx?.setDragItem(null);
      }}
      onDragEnter={reorder.onDragEnter}
      onDragOver={reorder.onDragOver}
      onDragLeave={reorder.onDragLeave}
      onDrop={reorder.onDrop}
      class={[
        "gi-entity-row group/row relative py-2.5 border-b border-[var(--gi-editor-separator)] last:border-b-0 transition",
        props.dragItem ? "select-none" : "",
        isDraggingSelf() ? "gi-dragging" : "",
        reorder.insertClass(),
      ]}
    >
      <div class="flex items-center gap-2.5">
        <Show when={props.dragItem}>
          <span class="text-[var(--gi-editor-text-tertiary)] cursor-grab active:cursor-grabbing shrink-0">
            <GripIcon class="w-3.5 h-3.5" />
          </span>
        </Show>

        <div class="flex-1 min-w-0">
          <div class="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-2">
            <div
              role={props.onInspect ? "button" : undefined}
              tabindex={props.onInspect ? 0 : undefined}
              onClick={() => props.onInspect?.()}
              onKeyDown={(event) => {
                if (
                  props.onInspect &&
                  (event.key === "Enter" || event.key === " ")
                ) {
                  event.preventDefault();
                  props.onInspect();
                }
              }}
              class={[
                "group/inspect flex-1 min-w-[140px] flex items-center gap-3 rounded-[7px]",
                props.onInspect
                  ? "cursor-pointer hover:bg-[var(--gi-editor-zone-bg)] transition-colors -mx-1 px-1 py-0.5"
                  : "",
              ]}
            >
              <Show when={props.imageSrc}>
                <div
                  class={[
                    "shrink-0 overflow-hidden rounded-[7px] bg-[var(--gi-editor-surface-subtle)] border border-[var(--gi-editor-border)]",
                    props.imageMode === "card"
                      ? "w-[clamp(36px,7cqi,50px)] aspect-[7/12]"
                      : props.imageMode === "zone"
                        ? "w-[clamp(40px,8cqi,56px)] aspect-[28/33]"
                        : "w-10 h-10",
                  ]}
                >
                  <img
                    src={props.imageSrc}
                    alt=""
                    draggable="false"
                    class="w-full h-full object-cover object-center block"
                    loading="lazy"
                  />
                </div>
              </Show>

              <div class="flex-1 min-w-0">
                <div class="text-[13px] font-semibold text-[var(--gi-editor-text)] truncate">
                  {props.title}
                </div>
                <Show when={subtitleContent()}>
                  {(subtitle) => (
                    <div class="mt-0.5 text-[11px] text-[var(--gi-editor-text-tertiary)] truncate gi-tabular">
                      {subtitle()}
                    </div>
                  )}
                </Show>
                <Show when={dynamicTags().length > 0}>
                  <div class="mt-1 flex flex-wrap gap-1">
                    <For each={dynamicTags()}>
                      {(tag) => <Badge tone="accent">{tag}</Badge>}
                    </For>
                  </div>
                </Show>
              </div>

              <Show
                when={
                  props.onInspect &&
                  !(
                    (props.actions && props.actions.length > 0) ||
                    (props.menuActions && props.menuActions.length > 0)
                  )
                }
              >
                <ChevronRightIcon class="w-3.5 h-3.5 shrink-0 text-[var(--gi-editor-text-tertiary)] group-hover/row:text-[var(--gi-editor-text-secondary)] transition-colors" />
              </Show>
            </div>

            <Show
              when={
                (props.actions && props.actions.length > 0) ||
                (props.menuActions && props.menuActions.length > 0)
              }
            >
              <div class="flex shrink-0 items-center gap-1">
                <Show when={props.actions && props.actions.length > 0}>
                  <div class="gi-row-hover-actions flex flex-wrap items-center gap-1">
                    <For each={props.actions} keyed={false}>
                      {(action) => (
                        <button
                          type="button"
                          aria-label={action().title ?? action().label}
                          title={action().title ?? action().label}
                          disabled={action().disabled}
                          onClick={() => action().onClick()}
                          class={[
                            "h-7 inline-flex items-center justify-center rounded-[6px] text-[11px] font-medium whitespace-nowrap transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed",
                            action().icon ? "w-7" : "px-2",
                            actionToneClass(action().tone),
                          ]}
                        >
                          {action().icon ?? action().label}
                        </button>
                      )}
                    </For>
                  </div>
                </Show>
                <Show when={props.menuActions && props.menuActions.length > 0}>
                  <ActionMenu
                    items={props.menuActions ?? []}
                    triggerClass="gi-row-menu-btn"
                  />
                </Show>
              </div>
            </Show>
          </div>

          <Show when={props.footerActions && props.footerActions.length > 0}>
            <div class="flex flex-wrap items-center gap-1.5 pt-2">
              <For each={props.footerActions} keyed={false}>
                {(action) => (
                  <button
                    type="button"
                    disabled={action().disabled}
                    onClick={() => action().onClick()}
                    class="px-2.5 py-1 rounded-[6px] text-[11px] font-medium bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] hover:opacity-85 transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    {action().label}
                  </button>
                )}
              </For>
            </div>
          </Show>
        </div>
      </div>
    </div>
  );
}

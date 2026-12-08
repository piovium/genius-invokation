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

import { For, Show, createMemo, useContext } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { EntityTag, EntityType } from "@gi-tcg/core";
import { StateEditorContext } from "../context";
import { createTranslator } from "../i18n";
import { getEntityTypeLabel, getTagLabel } from "../state/constants";
import { Badge } from "./Controls";

const fallbackTranslator = createTranslator("zh-CN");

type RowEntityDefinition = {
  readonly type: EntityType;
  readonly tags: readonly EntityTag[];
};

export interface EntityRowAction {
  readonly label: string;
  readonly onClick: () => void;
  readonly tone?: "default" | "accent" | "danger";
  readonly disabled?: boolean;
  readonly title?: string;
}

export interface EntityRowProps {
  imageSrc?: string;
  imageMode?: "card" | "zone" | "icon";
  title: JSX.Element;
  subtitle?: JSX.Element;
  tags?: readonly string[];
  definition?: RowEntityDefinition;
  actions?: readonly EntityRowAction[];
  footerActions?: readonly EntityRowAction[];
  variant?: "card" | "row";
}

export function EntityRow(props: EntityRowProps) {
  const editorCtx = useContext(StateEditorContext);
  const t = editorCtx ? editorCtx.t : fallbackTranslator;

  const allTags = createMemo(() => {
    const extra = props.tags ?? [];
    const def = props.definition;
    if (!def) {
      return extra;
    }
    const auto = [
      getEntityTypeLabel(def.type, t),
      ...def.tags.map((tag) => getTagLabel(tag, t)),
    ].filter((label) => label.trim() !== "");
    return [...auto, ...extra];
  });

  const actionToneClass = (tone: EntityRowAction["tone"]) => {
    switch (tone) {
      case "accent":
        return "bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] hover:opacity-85";
      case "danger":
        return "bg-[var(--gi-editor-danger-soft)] text-[var(--gi-editor-danger-text)] hover:opacity-85";
      default:
        return "bg-[var(--gi-editor-control-bg)] text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-control-hover)] hover:text-[var(--gi-editor-text)]";
    }
  };

  const isRow = () => props.variant === "row";

  return (
    <div
      class={
        isRow()
          ? "py-2.5 border-b border-[var(--gi-editor-separator)] last:border-b-0"
          : "rounded-[10px] border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] shadow-[var(--gi-editor-shadow)] overflow-hidden"
      }
    >
      <div class={["flex items-center gap-3", isRow() ? "" : "p-2.5"]}>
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
              class="w-full h-full object-cover object-center block"
              loading="lazy"
            />
          </div>
        </Show>

        <div class="flex-1 min-w-0 flex flex-wrap items-center justify-between gap-x-2.5 gap-y-2">
          <div class="flex-1 min-w-[132px]">
            <div class="text-[13px] font-semibold text-[var(--gi-editor-text)] truncate">
              {props.title}
            </div>
            <Show when={props.subtitle}>
              <div class="mt-0.5 text-[11px] text-[var(--gi-editor-text-tertiary)] truncate gi-tabular">
                {props.subtitle}
              </div>
            </Show>
            <Show when={allTags().length > 0}>
              <div class="mt-1.5 flex flex-wrap gap-1">
                <For each={allTags()}>
                  {(tag) => <Badge>{tag}</Badge>}
                </For>
              </div>
            </Show>
          </div>

          <Show when={props.actions && props.actions.length > 0}>
            <div class="flex flex-wrap shrink-0 items-center gap-1">
              <For each={props.actions}>
                {(action) => (
                  <button
                    type="button"
                    title={action.title ?? action.label}
                    disabled={action.disabled}
                    onClick={() => action.onClick()}
                    class={[
                      "h-7 px-2 rounded-[6px] text-[11px] font-medium whitespace-nowrap transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed",
                      actionToneClass(action.tone),
                    ]}
                  >
                    {action.label}
                  </button>
                )}
              </For>
            </div>
          </Show>
        </div>
      </div>

      <Show when={props.footerActions && props.footerActions.length > 0}>
        <div
          class={
            isRow()
              ? [
                  "flex flex-wrap items-center gap-1.5 pt-2",
                  props.imageSrc ? "pl-[52px]" : "",
                ].join(" ")
              : "flex flex-wrap items-center gap-1.5 px-2.5 py-2 border-t border-[var(--gi-editor-separator)] bg-[var(--gi-editor-surface-subtle)]"
          }
        >
          <For each={props.footerActions}>
            {(action) => (
              <button
                type="button"
                disabled={action.disabled}
                onClick={() => action.onClick()}
                class="px-2.5 py-1 rounded-[6px] text-[11px] font-medium bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] hover:opacity-85 transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
              >
                {action.label}
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

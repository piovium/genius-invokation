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

import { Show, createMemo, omit } from "solid-js";
import type { ComponentProps } from "@solidjs/web";
import { useEditorTranslator } from "../../context";
import { PlusIcon } from "../Icons";

export interface ButtonProps extends ComponentProps<"button"> {
  variant?: "default" | "primary" | "subtle" | "danger" | "accentSoft";
  size?: "sm" | "md";
}

export function Button(props: ButtonProps) {
  const rest = omit(props, "variant", "size", "class", "children");
  const variantClass = createMemo(() => {
    switch (props.variant) {
      case "primary":
        return "bg-[var(--gi-editor-accent)] text-white hover:bg-[var(--gi-editor-accent-hover)] border border-transparent shadow-xs";
      case "accentSoft":
        return "bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] hover:opacity-85 border border-transparent";
      case "danger":
        return "bg-[var(--gi-editor-danger-soft)] text-[var(--gi-editor-danger-text)] hover:opacity-85 border border-transparent";
      case "subtle":
        return "bg-transparent text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-control-bg)] hover:text-[var(--gi-editor-text)] border border-transparent";
      default:
        return "bg-[var(--gi-editor-control-bg)] text-[var(--gi-editor-text)] hover:bg-[var(--gi-editor-control-hover)] border border-[var(--gi-editor-border)]";
    }
  });

  const sizeClass = () =>
    props.size === "sm"
      ? "px-2.5 py-1 text-[12px] rounded-[7px]"
      : "px-3.5 py-1.5 text-[13px] rounded-[8px]";

  return (
    <button
      type="button"
      {...rest}
      class={[
        "gi-editor-control inline-flex items-center justify-center gap-1.5 font-medium whitespace-nowrap transition-all active:enabled:scale-[0.97] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
        sizeClass(),
        variantClass(),
        props.class,
      ]}
    >
      {props.children}
    </button>
  );
}

export function AddRowButton(props: {
  label: string;
  disabled?: boolean;
  variant?: "dashed" | "row";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={props.disabled}
      onClick={() => props.onClick()}
      class={
        props.variant === "row"
          ? "w-full flex items-center justify-center gap-1.5 py-2 mt-1 rounded-[7px] text-[13px] font-medium text-[var(--gi-editor-accent-text)] bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-accent-soft)] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          : "w-full flex items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-subtle)] px-3 py-2.5 text-[13px] font-medium text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-accent-text)] hover:border-[var(--gi-editor-accent)] hover:bg-[var(--gi-editor-accent-soft)] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
      }
    >
      <PlusIcon class="w-3.5 h-3.5" />
      <span>{props.label}</span>
    </button>
  );
}

export function IssueBadge(props: { count?: number; class?: string }) {
  const t = useEditorTranslator();
  return (
    <Show when={(props.count ?? 0) > 0}>
      <span
        title={t("board.validationBadge", { count: props.count ?? 0 })}
        aria-label={t("board.validationBadge", { count: props.count ?? 0 })}
        class={[
          "inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-[var(--gi-editor-danger)] text-white text-[10px] font-semibold leading-none whitespace-nowrap gi-tabular shrink-0",
          props.class,
        ]}
      >
        {props.count}
      </span>
    </Show>
  );
}

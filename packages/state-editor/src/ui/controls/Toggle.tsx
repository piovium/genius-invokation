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
import type { JSX } from "@solidjs/web";
import { ChevronDownIcon } from "../Icons";

export function Switch(props: {
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={props.ariaLabel}
      aria-checked={props.checked ? "true" : "false"}
      disabled={props.disabled}
      onClick={() => props.onChange(!props.checked)}
      class={[
        "relative inline-flex h-[22px] w-[38px] p-0.5 shrink-0 cursor-pointer rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gi-editor-accent)] disabled:cursor-not-allowed disabled:opacity-45",
        props.checked
          ? "bg-[var(--gi-editor-accent)]"
          : "bg-[var(--gi-editor-switch-off)]",
      ]}
    >
      <span
        class={[
          "pointer-events-none inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform duration-200 ease-[var(--gi-ease-bounce)]",
          props.checked ? "translate-x-4" : "translate-x-0",
        ]}
      />
    </button>
  );
}

export function SelectField<T extends string | number>(props: {
  value: T;
  options: readonly {
    readonly value: T;
    readonly label: string;
    readonly disabled?: boolean;
  }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  ariaLabel?: string;
  class?: string;
}) {
  return (
    <div class="relative inline-flex max-w-full items-center">
      <select
        aria-label={props.ariaLabel}
        value={String(props.value ?? "")}
        disabled={props.disabled}
        onChange={(event) => {
          const matched = props.options.find(
            (option) =>
              !option.disabled &&
              String(option.value) === event.currentTarget.value,
          );
          if (matched) {
            props.onChange(matched.value);
          }
        }}
        class={[
          "appearance-none max-w-full truncate h-[28px] rounded-[6px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface)] shadow-[var(--gi-editor-control-shadow)] pl-2.5 pr-7 text-[13px] text-[var(--gi-editor-text)] outline-none focus:border-[var(--gi-editor-accent)] focus:ring-[3px] focus:ring-[var(--gi-editor-accent-ring)] transition disabled:opacity-45 disabled:cursor-not-allowed",
          props.class,
        ]}
      >
        <For each={props.options} keyed={(option) => option.value}>
          {(option) => (
            <option
              value={String(option().value)}
              disabled={option().disabled}
            >
              {option().label}
            </option>
          )}
        </For>
      </select>
      <ChevronDownIcon class="w-3.5 h-3.5 pointer-events-none absolute right-2 text-[var(--gi-editor-text-secondary)]" />
    </div>
  );
}

export function Badge(props: {
  children: JSX.Element;
  tone?: "neutral" | "accent" | "success" | "warning" | "danger" | "special";
  class?: string;
}) {
  const toneClass = createMemo(() => {
    switch (props.tone) {
      case "accent":
        return "bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]";
      case "success":
        return "bg-[var(--gi-editor-success-soft)] text-[var(--gi-editor-success-text)]";
      case "warning":
        return "bg-[var(--gi-editor-warning-soft)] text-[var(--gi-editor-warning-text)]";
      case "danger":
        return "bg-[var(--gi-editor-danger-soft)] text-[var(--gi-editor-danger-text)]";
      case "special":
        return "bg-[var(--gi-editor-special-soft)] text-[var(--gi-editor-special-text)]";
      default:
        return "bg-[var(--gi-editor-surface-subtle)] text-[var(--gi-editor-text-secondary)] border border-[var(--gi-editor-border)]";
    }
  });

  return (
    <span
      class={[
        "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium leading-tight whitespace-nowrap gi-tabular",
        toneClass(),
        props.class,
      ]}
    >
      {props.children}
    </span>
  );
}

export function EmptyState(props: { title: string; description?: string }) {
  return (
    <div class="px-4 py-4 text-center">
      <div class="text-[13px] font-medium text-[var(--gi-editor-text-secondary)]">
        {props.title}
      </div>
      <Show when={props.description}>
        <div class="mt-1 text-[12px] text-[var(--gi-editor-text-tertiary)]">
          {props.description}
        </div>
      </Show>
    </div>
  );
}

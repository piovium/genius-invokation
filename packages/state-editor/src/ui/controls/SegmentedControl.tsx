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

import { For } from "solid-js";

export function SegmentedControl<T extends string | number>(props: {
  value: T;
  options: readonly { readonly value: T; readonly label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  size?: "sm" | "md";
  ariaLabel?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={props.ariaLabel}
      class="inline-flex max-w-full flex-wrap items-center rounded-[8px] bg-[var(--gi-editor-control-bg)] p-0.5 border border-[var(--gi-editor-border)]"
    >
      <For each={props.options} keyed={(option) => option.value}>
        {(option, index) => {
          const active = () => option().value === props.value;
          return (
            <button
              type="button"
              role="radio"
              tabindex={active() ? 0 : -1}
              aria-checked={active() ? "true" : "false"}
              disabled={props.disabled}
              onClick={() => props.onChange(option().value)}
              onKeyDown={(event) => {
                if (props.disabled || props.options.length < 2) {
                  return;
                }
                const delta =
                  event.key === "ArrowRight" || event.key === "ArrowDown"
                    ? 1
                    : event.key === "ArrowLeft" || event.key === "ArrowUp"
                      ? -1
                      : 0;
                if (delta === 0) {
                  return;
                }
                event.preventDefault();
                const nextIndex =
                  (index() + delta + props.options.length) %
                  props.options.length;
                props.onChange(props.options[nextIndex].value);
                const sibling = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                  '[role="radio"]',
                )[nextIndex];
                sibling?.focus();
              }}
              class={[
                "rounded-[6px] border font-medium whitespace-nowrap transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed",
                props.size === "sm"
                  ? "px-2 py-0.5 text-[11px]"
                  : "px-2.5 py-1 text-[12px]",
                active()
                  ? "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-elevated)] text-[var(--gi-editor-text)] shadow-xs"
                  : "border-transparent text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)]",
              ]}
            >
              {option().label}
            </button>
          );
        }}
      </For>
    </div>
  );
}

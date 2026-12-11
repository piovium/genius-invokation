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
import type { JSX } from "@solidjs/web";

export function FormRow(props: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: JSX.Element;
  stacked?: boolean;
  class?: string;
}) {
  return (
    <div
      class={[
        "gi-form-row",
        props.stacked
          ? "flex flex-col gap-2 py-2"
          : "flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2",
        props.class,
      ]}
    >
      <div class="min-w-0">
        {props.htmlFor ? (
          <label
            for={props.htmlFor}
            class="gi-form-label block text-[13px] font-medium text-[var(--gi-editor-text)] leading-snug cursor-pointer"
          >
            {props.label}
          </label>
        ) : (
          <div class="gi-form-label text-[13px] font-medium text-[var(--gi-editor-text)] leading-snug">
            {props.label}
          </div>
        )}
        <Show when={props.hint}>
          <div class="mt-0.5 text-[11px] text-[var(--gi-editor-text-tertiary)] leading-snug">
            {props.hint}
          </div>
        </Show>
      </div>
      <div
        class={
          props.stacked
            ? "w-full"
            : "shrink-0 max-w-full flex items-center"
        }
      >
        {props.children}
      </div>
    </div>
  );
}

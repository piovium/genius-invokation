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

import { Show, onSettled } from "solid-js";
import { useEditorTranslator } from "../../context";
import { CloseIcon, SearchIcon } from "../Icons";

export function SearchInput(props: {
  ref?: (el: HTMLInputElement) => void;
  value: string;
  onInput: (value: string) => void;
  onEnter?: () => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  placeholder?: string;
  autofocus?: boolean;
  class?: string;
}) {
  const t = useEditorTranslator();
  let inputRef!: HTMLInputElement;

  onSettled(() => {
    if (props.autofocus && inputRef) {
      inputRef.focus();
    }
  });

  return (
    <div
      class={[
        "flex items-center gap-2 h-[32px] rounded-[7px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-input-bg)] shadow-[var(--gi-editor-input-shadow)] px-2.5 focus-within:border-[var(--gi-editor-accent)] focus-within:ring-[3px] focus-within:ring-[var(--gi-editor-accent-ring)] transition",
        props.class,
      ]}
    >
      <SearchIcon class="w-3.5 h-3.5 text-[var(--gi-editor-text-tertiary)]" />
      <input
        ref={(el) => {
          inputRef = el;
          props.ref?.(el);
        }}
        type="text"
        autofocus={props.autofocus}
        value={props.value}
        placeholder={props.placeholder ?? t("searchPlaceholder")}
        onInput={(event) => props.onInput(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.isComposing || event.keyCode === 229) {
            return;
          }
          if (event.key === "Escape" && props.value.length > 0) {
            event.preventDefault();
            event.stopPropagation();
            props.onInput("");
            return;
          }
          props.onKeyDown?.(event);
          if (!event.defaultPrevented && props.onEnter && event.key === "Enter") {
            event.preventDefault();
            props.onEnter();
          }
        }}
        class="w-full min-w-0 bg-transparent border-0 p-0 outline-none text-[13px] text-[var(--gi-editor-text)] placeholder:text-[var(--gi-editor-text-tertiary)]"
      />
      <Show when={props.value.length > 0}>
        <button
          type="button"
          onClick={() => {
            props.onInput("");
            inputRef?.focus();
          }}
          class="w-4 h-4 p-0 shrink-0 flex items-center justify-center rounded-full bg-[var(--gi-editor-control-bg)] text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-control-hover)] hover:text-[var(--gi-editor-text)] transition cursor-pointer"
          aria-label={t("clearSearch")}
        >
          <CloseIcon class="w-2.5 h-2.5" />
        </button>
      </Show>
    </div>
  );
}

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

import { Show, createEffect, createSignal, untrack } from "solid-js";
import { useEditorTranslator } from "../context";
import { Button } from "./Controls";

export function RawJsonEditor<T>(props: {
  value: T;
  label?: string;
  parse?: (raw: unknown) => { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };
  onCommit: (value: T) => void;
  rows?: number;
}) {
  const t = useEditorTranslator();
  let textareaRef!: HTMLTextAreaElement;

  const formatValue = (value: T) => JSON.stringify(value, null, 2);
  const [draft, setDraft] = createSignal(untrack(() => formatValue(props.value)));
  const [error, setError] = createSignal("");

  createEffect(
    () => props.value,
    (next) => {
      if (
        typeof document !== "undefined" &&
        document.activeElement === textareaRef
      ) {
        return;
      }
      if (error() !== "") {
        return;
      }
      setDraft(formatValue(next));
      setError("");
    },
  );

  const handleInput = (rawText: string) => {
    setDraft(rawText);
    try {
      const parsed = JSON.parse(rawText) as unknown;
      if (props.parse) {
        const validated = props.parse(parsed);
        if (!validated.ok) {
          setError(validated.error);
          return;
        }
        setError("");
        props.onCommit(validated.value);
        return;
      }
      setError("");
      props.onCommit(parsed as T);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const revertDraft = () => {
    setDraft(formatValue(props.value));
    setError("");
  };

  return (
    <div class="space-y-1.5 py-1">
      <Show when={props.label}>
        <div class="text-[12px] font-semibold text-[var(--gi-editor-text-secondary)]">
          {props.label}
        </div>
      </Show>
      <textarea
        ref={textareaRef}
        rows={props.rows ?? 6}
        value={draft()}
        placeholder={t("rawJson")}
        onInput={(event) => handleInput(event.currentTarget.value)}
        class={[
          "w-full min-h-[120px] p-3 rounded-[8px] border bg-[var(--gi-editor-input-bg)] shadow-[var(--gi-editor-input-shadow)] font-mono text-[12px] text-[var(--gi-editor-text)] outline-none resize-y gi-editor-scroll transition",
          error()
            ? "border-[var(--gi-editor-danger)] focus:ring-[3px] focus:ring-[var(--gi-editor-danger-ring)]"
            : "border-[var(--gi-editor-border-strong)] focus:border-[var(--gi-editor-accent)] focus:ring-[3px] focus:ring-[var(--gi-editor-accent-ring)]",
        ]}
      />
      <Show when={error()}>
        <div class="flex items-center justify-between gap-2 text-[11px] text-[var(--gi-editor-danger-text)]">
          <span class="min-w-0 truncate">{error()}</span>
          <Button size="sm" variant="subtle" onClick={revertDraft}>
            {t("revertJson")}
          </Button>
        </div>
      </Show>
    </div>
  );
}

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

import { Show, createEffect, createMemo, createSignal, untrack } from "solid-js";
import { useEditorTranslator } from "../../context";
import { MinusIcon, PlusIcon } from "../Icons";

export interface NumberStepperProps {
  value: number | undefined;
  onChange: (value: number) => void;
  mode?: "integer" | "number";
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  readOnly?: boolean;
  hideSteppers?: boolean;
  widthClass?: string;
  ariaLabel?: string;
}

export function NumberStepper(props: NumberStepperProps) {
  const t = useEditorTranslator();
  let inputRef!: HTMLInputElement;

  const formatPropValue = (value: number | undefined): string =>
    typeof value === "number" && Number.isFinite(value) ? String(value) : "";

  const validateRaw = (
    raw: string,
  ): { readonly value: number } | { readonly error: string } => {
    const trimmed = raw.trim();
    if (trimmed === "") {
      return { error: t("val.numberInvalid") };
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      return { error: t("val.numberInvalid") };
    }
    if (props.mode !== "number" && !Number.isSafeInteger(parsed)) {
      return { error: t("val.numberIntegerInvalid") };
    }
    if (
      (typeof props.min === "number" && parsed < props.min) ||
      (typeof props.max === "number" && parsed > props.max)
    ) {
      return {
        error: t("val.numberRangeInvalid", {
          min: typeof props.min === "number" ? String(props.min) : "-∞",
          max: typeof props.max === "number" ? String(props.max) : "+∞",
        }),
      };
    }
    return { value: parsed };
  };

  const [draftText, setDraftText] = createSignal(
    untrack(() => formatPropValue(props.value)),
  );
  const validationResult = createMemo(() => validateRaw(draftText()));
  const invalid = () => "error" in validationResult();

  const currentNumericValue = () =>
    typeof props.value === "number" && Number.isFinite(props.value)
      ? props.value
      : 0;

  createEffect(
    () => props.value,
    (nextValue) => {
      const propText = formatPropValue(nextValue);
      const isFocused =
        typeof document !== "undefined" && document.activeElement === inputRef;
      const current = validateRaw(draftText());
      if (isFocused && "value" in current && current.value === nextValue) {
        return;
      }
      setDraftText(propText);
    },
  );

  createEffect(validationResult, (result) => {
    if (inputRef) {
      inputRef.setCustomValidity("error" in result ? result.error : "");
    }
  });

  const stepAmount = (shiftKey = false) =>
    (props.step ?? 1) * (shiftKey ? 5 : 1);

  const applyDelta = (delta: number) => {
    if (props.disabled || props.readOnly) {
      return;
    }
    const rawNext = currentNumericValue() + delta;
    const minClamped =
      typeof props.min === "number" ? Math.max(props.min, rawNext) : rawNext;
    const clamped =
      typeof props.max === "number"
        ? Math.min(props.max, minClamped)
        : minClamped;
    setDraftText(String(clamped));
    if (inputRef) {
      inputRef.setCustomValidity("");
    }
    props.onChange(clamped);
  };

  const canDecrement = () =>
    !props.disabled &&
    !props.readOnly &&
    (typeof props.min !== "number" || currentNumericValue() > props.min);

  const canIncrement = () =>
    !props.disabled &&
    !props.readOnly &&
    (typeof props.max !== "number" || currentNumericValue() < props.max);

  return (
    <div
      class={[
        "inline-flex items-center h-[28px] rounded-[6px] border bg-[var(--gi-editor-input-bg)] shadow-[var(--gi-editor-input-shadow)] overflow-hidden transition",
        invalid()
          ? "border-[var(--gi-editor-danger)] ring-[3px] ring-[var(--gi-editor-danger-ring)]"
          : "border-[var(--gi-editor-border-strong)] focus-within:border-[var(--gi-editor-accent)] focus-within:ring-[3px] focus-within:ring-[var(--gi-editor-accent-ring)]",
      ]}
    >
      <Show when={!props.hideSteppers}>
        <button
          type="button"
          tabindex={-1}
          disabled={!canDecrement()}
          onClick={(event) => applyDelta(-stepAmount(event.shiftKey))}
          class="w-7 h-full flex items-center justify-center bg-[var(--gi-editor-surface-subtle)] text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-control-hover)] hover:text-[var(--gi-editor-text)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors border-r border-[var(--gi-editor-separator)] cursor-pointer"
          aria-label={t("decrease")}
        >
          <MinusIcon class="w-3 h-3" />
        </button>
      </Show>
      <input
        ref={inputRef}
        role="spinbutton"
        aria-label={props.ariaLabel}
        aria-invalid={invalid() ? "true" : "false"}
        aria-valuemin={props.min}
        aria-valuemax={props.max}
        aria-valuenow={
          typeof props.value === "number" && Number.isFinite(props.value)
            ? props.value
            : undefined
        }
        type="text"
        inputmode={props.mode === "number" ? "decimal" : "numeric"}
        value={draftText()}
        disabled={props.disabled}
        readonly={props.readOnly}
        required
        onInput={(event) => {
          const raw = event.currentTarget.value;
          setDraftText(raw);
          const result = validateRaw(raw);
          event.currentTarget.setCustomValidity(
            "error" in result ? result.error : "",
          );
          if ("value" in result && result.value !== props.value) {
            props.onChange(result.value);
          }
        }}
        onBlur={(event) => {
          const raw = event.currentTarget.value;
          const result = validateRaw(raw);
          if ("error" in result) {
            const fallback = formatPropValue(props.value);
            setDraftText(fallback);
            const fallbackResult = validateRaw(fallback);
            event.currentTarget.setCustomValidity(
              "error" in fallbackResult ? fallbackResult.error : "",
            );
            return;
          }
          if (result.value !== props.value) {
            props.onChange(result.value);
          }
          setDraftText(formatPropValue(result.value));
          event.currentTarget.setCustomValidity("");
        }}
        onKeyDown={(event) => {
          if (props.disabled || props.readOnly) {
            return;
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            applyDelta(stepAmount(event.shiftKey));
          } else if (event.key === "ArrowDown") {
            event.preventDefault();
            applyDelta(-stepAmount(event.shiftKey));
          } else if (event.key === "Escape") {
            const committed = formatPropValue(props.value);
            if (draftText() !== committed) {
              event.preventDefault();
              event.stopPropagation();
              setDraftText(committed);
              const fallbackResult = validateRaw(committed);
              event.currentTarget.setCustomValidity(
                "error" in fallbackResult ? fallbackResult.error : "",
              );
            }
          }
        }}
        class={[
          "h-full px-1.5 m-0 border-0 appearance-none text-center text-[13px] font-medium bg-transparent text-[var(--gi-editor-text)] outline-none gi-tabular disabled:opacity-50 disabled:cursor-not-allowed",
          props.widthClass ?? "w-14",
        ]}
      />
      <Show when={!props.hideSteppers}>
        <button
          type="button"
          tabindex={-1}
          disabled={!canIncrement()}
          onClick={(event) => applyDelta(stepAmount(event.shiftKey))}
          class="w-7 h-full flex items-center justify-center bg-[var(--gi-editor-surface-subtle)] text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-control-hover)] hover:text-[var(--gi-editor-text)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors border-l border-[var(--gi-editor-separator)] cursor-pointer"
          aria-label={t("increase")}
        >
          <PlusIcon class="w-3 h-3" />
        </button>
      </Show>
    </div>
  );
}

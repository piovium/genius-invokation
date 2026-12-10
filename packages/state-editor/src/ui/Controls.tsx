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
  createEffect,
  createMemo,
  createSignal,
  omit,
  onSettled,
  untrack,
} from "solid-js";
import { Portal, type ComponentProps, type JSX } from "@solidjs/web";
import { useEditorTranslator } from "../context";
import {
  ChevronDownIcon,
  CloseIcon,
  MinusIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SearchIcon,
} from "./Icons";

export function FormRow(props: {
  label: string;
  hint?: string;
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
        <div class="gi-form-label text-[13px] font-medium text-[var(--gi-editor-text)] leading-snug">
          {props.label}
        </div>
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

  const parseAndCheck = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (trimmed === "") {
      return null;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      return null;
    }
    if (props.mode !== "number" && !Number.isSafeInteger(parsed)) {
      return null;
    }
    if (typeof props.min === "number" && parsed < props.min) {
      return null;
    }
    if (typeof props.max === "number" && parsed > props.max) {
      return null;
    }
    return parsed;
  };

  const [draftText, setDraftText] = createSignal(
    untrack(() => formatPropValue(props.value)),
  );
  const invalid = createMemo(() => parseAndCheck(draftText()) === null);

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
      const currentParsed = parseAndCheck(draftText());
      if (isFocused && currentParsed !== null && currentParsed === nextValue) {
        return;
      }
      setDraftText(propText);
    },
  );

  createEffect(invalid, (isInvalid) => {
    if (inputRef) {
      inputRef.setCustomValidity(isInvalid ? " " : "");
    }
  });

  const stepAmount = () => props.step ?? 1;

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
          onClick={() => applyDelta(-stepAmount())}
          class="w-7 h-full flex items-center justify-center bg-[var(--gi-editor-surface-subtle)] text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-control-hover)] hover:text-[var(--gi-editor-text)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors border-r border-[var(--gi-editor-separator)] cursor-pointer"
          aria-label={t("decrease")}
        >
          <MinusIcon class="w-3 h-3" />
        </button>
      </Show>
      <input
        ref={inputRef}
        aria-label={props.ariaLabel}
        type="text"
        inputmode={props.mode === "number" ? "decimal" : "numeric"}
        value={draftText()}
        disabled={props.disabled}
        readonly={props.readOnly}
        required
        onInput={(event) => {
          const raw = event.currentTarget.value;
          setDraftText(raw);
          const parsed = parseAndCheck(raw);
          event.currentTarget.setCustomValidity(parsed === null ? " " : "");
          if (parsed !== null && parsed !== props.value) {
            props.onChange(parsed);
          }
        }}
        onBlur={(event) => {
          const raw = event.currentTarget.value;
          const parsed = parseAndCheck(raw);
          if (parsed === null) {
            const fallback = formatPropValue(props.value);
            setDraftText(fallback);
            event.currentTarget.setCustomValidity(
              parseAndCheck(fallback) === null ? " " : "",
            );
            return;
          }
          if (parsed !== props.value) {
            props.onChange(parsed);
          }
          setDraftText(formatPropValue(parsed));
          event.currentTarget.setCustomValidity("");
        }}
        onKeyDown={(event) => {
          if (props.disabled || props.readOnly) {
            return;
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            applyDelta(stepAmount());
          } else if (event.key === "ArrowDown") {
            event.preventDefault();
            applyDelta(-stepAmount());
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
          onClick={() => applyDelta(stepAmount())}
          class="w-7 h-full flex items-center justify-center bg-[var(--gi-editor-surface-subtle)] text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-control-hover)] hover:text-[var(--gi-editor-text)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors border-l border-[var(--gi-editor-separator)] cursor-pointer"
          aria-label={t("increase")}
        >
          <PlusIcon class="w-3 h-3" />
        </button>
      </Show>
    </div>
  );
}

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

export function SegmentedControl<T extends string | number>(props: {
  value: T;
  options: readonly { readonly value: T; readonly label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  return (
    <div
      role="radiogroup"
      class="inline-flex max-w-full flex-wrap items-center rounded-[8px] bg-[var(--gi-editor-control-bg)] p-0.5 border border-[var(--gi-editor-border)]"
    >
      <For each={props.options} keyed={(option) => option.value}>
        {(option, index) => {
          const active = () => option().value === props.value;
          return (
            <button
              type="button"
              role="radio"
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

export function SearchInput(props: {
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
        ref={inputRef}
        type="text"
        autofocus={props.autofocus}
        value={props.value}
        placeholder={props.placeholder ?? t("searchPlaceholder")}
        onInput={(event) => props.onInput(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.isComposing || event.keyCode === 229) {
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
          onClick={() => props.onInput("")}
          class="w-4 h-4 p-0 shrink-0 flex items-center justify-center rounded-full bg-[var(--gi-editor-control-bg)] text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-control-hover)] hover:text-[var(--gi-editor-text)] transition cursor-pointer"
          aria-label={t("clearSearch")}
        >
          <CloseIcon class="w-2.5 h-2.5" />
        </button>
      </Show>
    </div>
  );
}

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

export interface ActionMenuItem {
  readonly label: string;
  readonly icon?: JSX.Element;
  readonly tone?: "default" | "accent" | "danger";
  readonly disabled?: boolean;
  readonly dividerBefore?: boolean;
  readonly onClick: () => void;
}

export function ActionMenu(props: {
  readonly items: readonly ActionMenuItem[];
  readonly footer?: JSX.Element;
  readonly ariaLabel?: string;
  readonly title?: string;
  readonly triggerClass?: string;
  readonly size?: "sm" | "md";
  readonly align?: "left" | "right";
}) {
  const t = useEditorTranslator();
  const [open, setOpen] = createSignal(false);
  const [mountHost, setMountHost] = createSignal<HTMLElement | null>(null);
  const [coords, setCoords] = createSignal<{
    readonly position: "absolute" | "fixed";
    readonly top?: number;
    readonly bottom?: number;
    readonly left?: number;
    readonly right?: number;
    readonly dropUp: boolean;
    readonly alignLeft: boolean;
  }>({ position: "absolute", top: 0, right: 0, dropUp: false, alignLeft: false });

  let triggerRef!: HTMLButtonElement;
  let menuRef: HTMLDivElement | undefined;

  const hasIcons = createMemo(() =>
    props.items.some((item) => Boolean(item.icon)),
  );

  const resolveCoords = (host: HTMLElement | null) => {
    const rect = triggerRef.getBoundingClientRect();
    const estimatedWidth = 200;
    if (host && host.tagName !== "DIALOG") {
      const hostRect = host.getBoundingClientRect();
      const spaceBelow = hostRect.bottom - rect.bottom;
      const spaceAbove = rect.top - hostRect.top;
      const dropUp = spaceBelow < 220 && spaceAbove > spaceBelow;
      const preferLeft = props.align === "left";
      const alignLeft = preferLeft
        ? hostRect.right - rect.left >= estimatedWidth + 8 ||
          rect.right - hostRect.left < hostRect.right - rect.left
        : rect.right - hostRect.left < estimatedWidth + 8 &&
          hostRect.right - rect.left >= estimatedWidth + 8;
      const baseY = dropUp
        ? { bottom: Math.max(8, hostRect.bottom - rect.top + 6) }
        : { top: Math.min(hostRect.height - 16, rect.bottom - hostRect.top + 6) };
      const baseX = alignLeft
        ? { left: Math.max(8, rect.left - hostRect.left) }
        : { right: Math.max(8, hostRect.right - rect.right) };
      return {
        position: "absolute" as const,
        ...baseY,
        ...baseX,
        dropUp,
        alignLeft,
      };
    }
    const spaceBelow = window.innerHeight - rect.bottom;
    const dropUp = spaceBelow < 220 && rect.top > spaceBelow;
    const preferLeft = props.align === "left";
    const alignLeft = preferLeft
      ? window.innerWidth - rect.left >= estimatedWidth + 8 ||
        rect.right < window.innerWidth - rect.left
      : rect.right < estimatedWidth + 8 &&
        window.innerWidth - rect.left >= estimatedWidth + 8;
    const baseY = dropUp
      ? { bottom: Math.max(8, window.innerHeight - rect.top + 6) }
      : { top: Math.min(window.innerHeight - 16, rect.bottom + 6) };
    const baseX = alignLeft
      ? { left: Math.max(8, rect.left) }
      : { right: Math.max(8, window.innerWidth - rect.right) };
    return {
      position: "fixed" as const,
      ...baseY,
      ...baseX,
      dropUp,
      alignLeft,
    };
  };

  const openMenu = (focusTarget?: "first" | "last") => {
    if (!triggerRef) {
      return;
    }
    const host = (triggerRef.closest("dialog[open]") ??
      triggerRef.closest(".gi-state-editor")) as HTMLElement | null;
    setMountHost(host);
    setCoords(resolveCoords(host));
    setOpen(true);
    if (focusTarget) {
      queueMicrotask(() => {
        const items = Array.from(
          menuRef?.querySelectorAll<HTMLButtonElement>(
            '[role="menuitem"]:not(:disabled)',
          ) ?? [],
        );
        if (items.length > 0) {
          const idx = focusTarget === "last" ? items.length - 1 : 0;
          items[idx].focus();
        }
      });
    }
  };

  createEffect(open, (isOpen) => {
    if (!isOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) {
        return;
      }
      if (
        triggerRef?.contains(event.target) ||
        menuRef?.contains(event.target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef?.focus();
        return;
      }
      if (
        event.key !== "ArrowDown" &&
        event.key !== "ArrowUp" &&
        event.key !== "Home" &&
        event.key !== "End"
      ) {
        return;
      }
      const items = Array.from(
        menuRef?.querySelectorAll<HTMLButtonElement>(
          '[role="menuitem"]:not(:disabled)',
        ) ?? [],
      );
      if (items.length === 0) {
        return;
      }
      event.preventDefault();
      const activeIdx =
        document.activeElement instanceof HTMLButtonElement
          ? items.indexOf(document.activeElement)
          : -1;
      if (event.key === "Home") {
        items[0].focus();
      } else if (event.key === "End") {
        items[items.length - 1].focus();
      } else if (event.key === "ArrowDown") {
        items[(activeIdx + 1) % items.length].focus();
      } else {
        items[activeIdx <= 0 ? items.length - 1 : activeIdx - 1].focus();
      }
    };
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && menuRef?.contains(event.target)) {
        return;
      }
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
    };
  });

  const itemToneClass = (tone: ActionMenuItem["tone"]) => {
    switch (tone) {
      case "accent":
        return "text-[var(--gi-editor-accent-text)] hover:bg-[var(--gi-editor-accent-soft)]";
      case "danger":
        return "text-[var(--gi-editor-danger-text)] hover:bg-[var(--gi-editor-danger-soft)]";
      default:
        return "text-[var(--gi-editor-text)] hover:bg-[var(--gi-editor-zone-hover)]";
    }
  };

  return (
    <div class="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open() ? "true" : "false"}
        aria-label={props.ariaLabel ?? t("moreActions")}
        title={props.title ?? props.ariaLabel ?? t("moreActions")}
        onClick={(event) => {
          event.stopPropagation();
          if (open()) {
            setOpen(false);
          } else {
            openMenu();
          }
        }}
        onKeyDown={(event) => {
          if (open()) {
            return;
          }
          if (event.key === "ArrowDown") {
            event.preventDefault();
            openMenu("first");
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            openMenu("last");
          }
        }}
        class={[
          "inline-flex items-center justify-center rounded-[7px] text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-control-bg)] hover:text-[var(--gi-editor-text)] transition-colors cursor-pointer",
          props.size === "md" ? "w-8 h-8" : "w-7 h-7",
          open() ? "bg-[var(--gi-editor-control-bg)] text-[var(--gi-editor-text)]" : "",
          props.triggerClass,
        ]}
      >
        <MoreHorizontalIcon class="w-4 h-4" />
      </button>

      <Show when={open()}>
        <Portal mount={mountHost() ?? document.body}>
          <div
            ref={menuRef}
            role="menu"
            onClick={(event) => event.stopPropagation()}
            style={{
              position: coords().position,
              "transform-origin": `${coords().dropUp ? "bottom" : "top"} ${coords().alignLeft ? "left" : "right"}`,
              ...(typeof coords().top === "number" ? { top: `${coords().top}px` } : {}),
              ...(typeof coords().bottom === "number"
                ? { bottom: `${coords().bottom}px` }
                : {}),
              ...(typeof coords().left === "number" ? { left: `${coords().left}px` } : {}),
              ...(typeof coords().right === "number" ? { right: `${coords().right}px` } : {}),
            }}
            class={[
              "z-50 min-w-[11.5rem] max-w-[min(18rem,calc(100vw-1rem))] rounded-[12px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)]/96 backdrop-blur-xl shadow-[var(--gi-editor-sheet-shadow)] p-1.5 space-y-0.5",
              coords().dropUp ? "gi-popover-enter-up" : "gi-popover-enter",
            ]}
          >
            <For each={props.items} keyed={(item) => item.label}>
              {(item) => (
                <>
                  <Show when={item().dividerBefore}>
                    <div
                      role="separator"
                      class="my-1 h-px bg-[var(--gi-editor-separator)] mx-1"
                    />
                  </Show>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={item().disabled}
                    onClick={() => {
                      if (item().disabled) {
                        return;
                      }
                      setOpen(false);
                      item().onClick();
                    }}
                    class={[
                      "w-full flex items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                      itemToneClass(item().tone),
                    ]}
                  >
                    <Show when={hasIcons()}>
                      <span class="w-4 h-4 flex items-center justify-center shrink-0 opacity-80">
                        {item().icon}
                      </span>
                    </Show>
                    <span class="truncate">{item().label}</span>
                  </button>
                </>
              )}
            </For>
            <Show when={props.footer}>{props.footer}</Show>
          </div>
        </Portal>
      </Show>
    </div>
  );
}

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
  createSignal,
  createUniqueId,
  omit,
  onCleanup,
} from "solid-js";
import type { ComponentProps, JSX } from "@solidjs/web";
import { useEditorTranslator } from "../context";
import { ChevronDownIcon, CloseIcon, MinusIcon, MoreHorizontalIcon, PlusIcon, SearchIcon } from "./Icons";

export type ButtonVariant =
  | "default"
  | "primary"
  | "accentSoft"
  | "subtle"
  | "danger"
  | "ghost";
export type ButtonSize = "sm" | "md";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  default:
    "bg-[var(--gi-editor-surface)] text-[var(--gi-editor-text)] border border-[var(--gi-editor-border-strong)] hover:bg-[var(--gi-editor-control-hover)] shadow-[var(--gi-editor-control-shadow)]",
  primary:
    "bg-[var(--gi-editor-accent)] text-white border border-transparent hover:bg-[var(--gi-editor-accent-hover)] shadow-[var(--gi-editor-control-shadow)]",
  accentSoft:
    "bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] border border-[var(--gi-editor-accent)]/25 hover:opacity-90",
  subtle:
    "bg-[var(--gi-editor-control-bg)] text-[var(--gi-editor-text)] border border-transparent hover:bg-[var(--gi-editor-control-hover)]",
  danger:
    "bg-[var(--gi-editor-danger-soft)] text-[var(--gi-editor-danger-text)] border border-[var(--gi-editor-danger-ring)] hover:opacity-90",
  ghost:
    "bg-transparent text-[var(--gi-editor-text-secondary)] border border-transparent hover:bg-[var(--gi-editor-control-bg)] hover:text-[var(--gi-editor-text)]",
};

export function Button(
  props: ComponentProps<"button"> & {
    variant?: ButtonVariant;
    size?: ButtonSize;
  },
) {
  const others = omit(props, "variant", "size", "class", "type");
  const sizeClass = () =>
    props.size === "sm"
      ? "h-7 px-2.5 text-[12px] rounded-[7px]"
      : "h-8 px-3 text-[13px] rounded-[8px]";

  return (
    <button
      {...others}
      type={props.type ?? "button"}
      class={[
        "gi-editor-control inline-flex items-center justify-center gap-1.5 font-medium transition cursor-pointer select-none disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap",
        sizeClass(),
        BUTTON_VARIANTS[props.variant ?? "default"],
        props.class,
      ]}
    />
  );
}

export function AddRowButton(props: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={() => props.onClick()}
      class="w-full py-2.5 px-3 text-[13px] font-medium text-[var(--gi-editor-accent-text)] hover:bg-[var(--gi-editor-accent-soft)] transition flex items-center justify-center gap-1.5 cursor-pointer"
    >
      <PlusIcon class="w-3.5 h-3.5" />
      <span>{props.label}</span>
    </button>
  );
}

export function Badge(props: {
  children: JSX.Element;
  tone?: "default" | "accent" | "danger" | "warning" | "success";
  class?: string;
}) {
  const tones = {
    default: "bg-[var(--gi-editor-control-bg)] text-[var(--gi-editor-text-secondary)]",
    accent: "bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]",
    danger: "bg-[var(--gi-editor-danger-soft)] text-[var(--gi-editor-danger-text)]",
    warning: "bg-[var(--gi-editor-warning-soft)] text-[var(--gi-editor-warning-text)]",
    success: "bg-[var(--gi-editor-success-soft)] text-[var(--gi-editor-success-text)]",
  };
  return (
    <span
      class={[
        "inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[11px] font-medium leading-4 gi-tabular whitespace-nowrap",
        tones[props.tone ?? "default"],
        props.class,
      ]}
    >
      {props.children}
    </span>
  );
}

export function IssueBadge(props: { count: number; class?: string }) {
  const t = useEditorTranslator();
  return (
    <Show when={props.count > 0}>
      <span
        aria-label={t("issuesCount", { count: props.count })}
        title={t("issuesCount", { count: props.count })}
        class={[
          "inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-full bg-[var(--gi-editor-danger)] text-white text-[10px] font-bold leading-none gi-tabular shadow-sm shrink-0",
          props.class,
        ]}
      >
        {props.count > 99 ? "99+" : props.count}
      </span>
    </Show>
  );
}

export function FormRow(props: {
  label: JSX.Element;
  description?: string;
  for?: string;
  children: JSX.Element;
}) {
  return (
    <div class="flex items-center justify-between gap-4 px-3.5 py-2.5 min-h-[42px]">
      <div class="min-w-0 flex-1">
        <Show
          when={props.for}
          fallback={
            <div class="text-[13px] font-medium leading-tight text-[var(--gi-editor-text)]">
              {props.label}
            </div>
          }
        >
          <label
            for={props.for}
            class="block text-[13px] font-medium leading-tight text-[var(--gi-editor-text)] cursor-pointer"
          >
            {props.label}
          </label>
        </Show>
        <Show when={props.description}>
          <div class="text-[11px] text-[var(--gi-editor-text-secondary)] mt-0.5 leading-snug">
            {props.description}
          </div>
        </Show>
      </div>
      <div class="shrink-0">{props.children}</div>
    </div>
  );
}

export function NumberStepper(props: {
  id?: string;
  value: number | undefined;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  hideSteppers?: boolean;
  widthClass?: string;
}) {
  const t = useEditorTranslator();
  const [draft, setDraft] = createSignal<string | null>(null);
  let inputRef!: HTMLInputElement;

  const stepVal = () => props.step ?? 1;
  const displayValue = () => {
    if (draft() !== null) {
      return draft() ?? "";
    }
    return typeof props.value === "number" && Number.isFinite(props.value)
      ? String(props.value)
      : "";
  };

  const clampAndCommit = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      inputRef.setCustomValidity(t("validation.enterFiniteNumber"));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      inputRef.setCustomValidity(t("validation.enterFiniteNumber"));
      return;
    }
    const min = props.min ?? Number.NEGATIVE_INFINITY;
    const max = props.max ?? Number.POSITIVE_INFINITY;
    const clamped = Math.min(max, Math.max(min, Math.trunc(parsed)));
    inputRef.setCustomValidity("");
    setDraft(null);
    props.onChange(clamped);
  };

  const bump = (direction: -1 | 1, shift: boolean) => {
    const base =
      typeof props.value === "number" && Number.isFinite(props.value)
        ? props.value
        : (props.min ?? 0);
    const delta = direction * stepVal() * (shift ? 5 : 1);
    const min = props.min ?? Number.NEGATIVE_INFINITY;
    const max = props.max ?? Number.POSITIVE_INFINITY;
    const next = Math.min(max, Math.max(min, base + delta));
    setDraft(null);
    props.onChange(next);
  };

  return (
    <div class="inline-flex items-center rounded-[8px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-input-bg)] shadow-[var(--gi-editor-input-shadow)] overflow-hidden focus-within:border-[var(--gi-editor-accent)] focus-within:ring-[3px] focus-within:ring-[var(--gi-editor-accent-ring)] transition">
      <Show when={!props.hideSteppers}>
        <button
          type="button"
          disabled={
            props.disabled ||
            (typeof props.min === "number" && (props.value ?? 0) <= props.min)
          }
          onClick={(e) => bump(-1, e.shiftKey)}
          aria-label={t("stepper.decrease")}
          class="w-[30px] h-[30px] flex items-center justify-center text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-control-bg)] hover:text-[var(--gi-editor-text)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition"
        >
          <MinusIcon class="w-3 h-3" />
        </button>
      </Show>
      <input
        ref={inputRef}
        id={props.id}
        type="text"
        inputmode="numeric"
        disabled={props.disabled}
        value={displayValue()}
        onInput={(e) => {
          setDraft(e.currentTarget.value);
          clampAndCommit(e.currentTarget.value);
        }}
        onBlur={() => {
          setDraft(null);
          inputRef.setCustomValidity("");
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setDraft(null);
            inputRef.setCustomValidity("");
            e.currentTarget.blur();
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            bump(1, e.shiftKey);
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            bump(-1, e.shiftKey);
          }
        }}
        class={[
          "h-[30px] px-2 text-center text-[13px] font-medium bg-transparent gi-tabular focus:outline-none",
          props.widthClass ?? "w-14",
          {
            "border-x border-[var(--gi-editor-separator)]": !props.hideSteppers,
          },
        ]}
      />
      <Show when={!props.hideSteppers}>
        <button
          type="button"
          disabled={
            props.disabled ||
            (typeof props.max === "number" && (props.value ?? 0) >= props.max)
          }
          onClick={(e) => bump(1, e.shiftKey)}
          aria-label={t("stepper.increase")}
          class="w-[30px] h-[30px] flex items-center justify-center text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-control-bg)] hover:text-[var(--gi-editor-text)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition"
        >
          <PlusIcon class="w-3 h-3" />
        </button>
      </Show>
    </div>
  );
}

export function SegmentedControl<T extends string | number>(props: {
  options: readonly {
    readonly value: T;
    readonly label: string;
    readonly title?: string;
  }[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  size?: "sm" | "md";
}) {
  return (
    <div
      role="radiogroup"
      aria-label={props.ariaLabel}
      class="inline-flex items-center p-0.5 rounded-[8px] bg-[var(--gi-editor-control-bg)] border border-[var(--gi-editor-border)]"
    >
      <For each={props.options}>
        {(option) => {
          const active = () => props.value === option.value;
          return (
            <button
              type="button"
              role="radio"
              aria-checked={active() ? "true" : "false"}
              title={option.title ?? option.label}
              onClick={() => props.onChange(option.value)}
              class={[
                "px-2.5 font-medium rounded-[6px] transition cursor-pointer whitespace-nowrap",
                props.size === "sm" ? "h-6 text-[11px]" : "h-7 text-[12px]",
                active()
                  ? "bg-[var(--gi-editor-surface-elevated)] text-[var(--gi-editor-text)] shadow-sm"
                  : "text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)]",
              ]}
            >
              {option.label}
            </button>
          );
        }}
      </For>
    </div>
  );
}

export function Switch(props: {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  return (
    <button
      id={props.id}
      type="button"
      role="switch"
      aria-checked={props.checked ? "true" : "false"}
      aria-label={props.ariaLabel}
      disabled={props.disabled}
      onClick={() => props.onChange(!props.checked)}
      class={[
        "relative inline-flex h-[22px] w-[38px] shrink-0 rounded-full p-0.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed",
        props.checked ? "bg-[var(--gi-editor-accent)]" : "bg-[var(--gi-editor-switch-off)]",
      ]}
    >
      <span
        aria-hidden="true"
        class={[
          "pointer-events-none inline-block h-[18px] w-[18px] rounded-full bg-white shadow transition-transform",
          props.checked ? "translate-x-4" : "translate-x-0",
        ]}
      />
    </button>
  );
}

export function SelectField(props: ComponentProps<"select">) {
  const others = omit(props, "class");
  return (
    <select
      {...others}
      class={[
        "gi-editor-control h-[30px] px-2.5 text-[13px] rounded-[8px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-input-bg)] text-[var(--gi-editor-text)] shadow-[var(--gi-editor-input-shadow)] outline-none focus:border-[var(--gi-editor-accent)] focus:ring-[3px] focus:ring-[var(--gi-editor-accent-ring)] transition",
        props.class,
      ]}
    />
  );
}

export function SearchInput(props: {
  value: string;
  onInput: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  autofocus?: boolean;
  class?: string;
}) {
  const t = useEditorTranslator();
  let inputRef!: HTMLInputElement;

  createEffect(
    () => Boolean(props.autofocus),
    (autofocus) => {
      if (autofocus) {
        queueMicrotask(() => inputRef.focus());
      }
    },
  );

  return (
    <div class={["relative flex items-center", props.class]}>
      <SearchIcon class="w-3.5 h-3.5 text-[var(--gi-editor-text-tertiary)] absolute left-2.5 pointer-events-none" />
      <input
        ref={inputRef}
        type="text"
        value={props.value}
        placeholder={props.placeholder}
        aria-label={props.ariaLabel ?? props.placeholder ?? t("search")}
        onInput={(e) => props.onInput(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && props.value) {
            e.preventDefault();
            e.stopPropagation();
            props.onInput("");
          }
        }}
        class="gi-editor-control w-full h-[32px] pl-8 pr-7 text-[13px] rounded-[8px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-input-bg)] shadow-[var(--gi-editor-input-shadow)] text-[var(--gi-editor-text)] placeholder:text-[var(--gi-editor-text-tertiary)] outline-none focus:border-[var(--gi-editor-accent)] focus:ring-[3px] focus:ring-[var(--gi-editor-accent-ring)] transition"
      />
      <Show when={props.value}>
        <button
          type="button"
          onClick={() => {
            props.onInput("");
            inputRef.focus();
          }}
          aria-label={t("clear")}
          class="absolute right-1.5 w-5 h-5 flex items-center justify-center rounded-full text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-control-bg)] cursor-pointer"
        >
          <CloseIcon class="w-3 h-3" />
        </button>
      </Show>
    </div>
  );
}

export function EmptyState(props: {
  title: string;
  description?: string;
  action?: JSX.Element;
}) {
  return (
    <div class="px-4 py-6 text-center rounded-[12px] border border-dashed border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)]">
      <div class="text-[13px] font-medium text-[var(--gi-editor-text-secondary)]">
        {props.title}
      </div>
      <Show when={props.description}>
        <div class="text-[11px] text-[var(--gi-editor-text-tertiary)] mt-1">
          {props.description}
        </div>
      </Show>
      <Show when={props.action}>
        <div class="mt-3 flex justify-center">{props.action}</div>
      </Show>
    </div>
  );
}

export function InspectorHeader(props: {
  title: string;
  subtitle?: string;
  badge?: JSX.Element;
  actions?: JSX.Element;
  flushTop?: boolean;
}) {
  return (
    <div
      class={[
        "gi-inspector-header sticky top-0 z-10 py-3 border-b border-[var(--gi-editor-separator)] bg-[var(--gi-editor-toolbar)] backdrop-blur-xl flex items-center justify-between gap-3",
        { "gi-inspector-header-flush": props.flushTop !== false },
      ]}
    >
      <div class="min-w-0">
        <div class="flex items-center gap-2 min-w-0">
          <h2 class="text-[15px] font-semibold tracking-[-0.01em] leading-tight truncate">
            {props.title}
          </h2>
          {props.badge}
        </div>
        <Show when={props.subtitle}>
          <p class="text-[12px] text-[var(--gi-editor-text-secondary)] mt-0.5 truncate">
            {props.subtitle}
          </p>
        </Show>
      </div>
      <Show when={props.actions}>
        <div class="flex items-center gap-1.5 shrink-0">{props.actions}</div>
      </Show>
    </div>
  );
}

export function GroupedSection(props: {
  title?: string;
  actions?: JSX.Element;
  children: JSX.Element;
  class?: string;
}) {
  return (
    <section class={["space-y-1.5", props.class]}>
      <Show when={props.title || props.actions}>
        <div class="flex items-center justify-between gap-2 px-1">
          <Show when={props.title}>
            <h3 class="text-[11px] font-semibold uppercase tracking-wider text-[var(--gi-editor-text-secondary)]">
              {props.title}
            </h3>
          </Show>
          <Show when={props.actions}>
            <div class="flex items-center gap-1">{props.actions}</div>
          </Show>
        </div>
      </Show>
      <div class="rounded-[12px] bg-[var(--gi-editor-surface)] border border-[var(--gi-editor-border)] divide-y divide-[var(--gi-editor-separator)] overflow-hidden">
        {props.children}
      </div>
    </section>
  );
}

export function DisclosureSection(props: {
  title: string;
  badge?: JSX.Element;
  defaultOpen?: boolean;
  children: JSX.Element;
}) {
  const [open, setOpen] = createSignal(Boolean(props.defaultOpen));
  const panelId = createUniqueId();
  return (
    <section class="rounded-[12px] bg-[var(--gi-editor-surface)] border border-[var(--gi-editor-border)] overflow-hidden">
      <button
        type="button"
        aria-expanded={open() ? "true" : "false"}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        class="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--gi-editor-control-bg)] transition cursor-pointer"
      >
        <div class="flex items-center gap-2 min-w-0">
          <span class="text-[13px] font-semibold">{props.title}</span>
          {props.badge}
        </div>
        <ChevronDownIcon
          class={[
            "w-3.5 h-3.5 text-[var(--gi-editor-text-secondary)] transition-transform",
            { "rotate-180": open() },
          ]}
        />
      </button>
      <Show when={open()}>
        <div
          id={panelId}
          class="gi-disclosure-enter border-t border-[var(--gi-editor-separator)] divide-y divide-[var(--gi-editor-separator)]"
        >
          {props.children}
        </div>
      </Show>
    </section>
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

export function DropdownMenu(props: {
  items: readonly ActionMenuItem[];
  footer?: JSX.Element;
  ariaLabel?: string;
  size?: "sm" | "md";
  triggerVariant?: ButtonVariant;
  triggerClass?: string;
}) {
  const t = useEditorTranslator();
  const [open, setOpen] = createSignal(false);
  let rootRef!: HTMLDivElement;

  createEffect(open, (isOpen) => {
    if (!isOpen) {
      return;
    }
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    onCleanup(() => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    });
  });

  return (
    <div ref={rootRef} class="relative inline-flex">
      <Button
        size={props.size ?? "sm"}
        variant={props.triggerVariant ?? "default"}
        aria-haspopup="menu"
        aria-expanded={open() ? "true" : "false"}
        aria-label={props.ariaLabel ?? t("moreActions")}
        onClick={() => setOpen((v) => !v)}
        class={["!px-2", props.triggerClass]}
      >
        <MoreHorizontalIcon class="w-3.5 h-3.5" />
      </Button>
      <Show when={open()}>
        <div
          role="menu"
          class="gi-popover-enter absolute right-0 top-full mt-1.5 min-w-[192px] max-h-[min(22rem,70dvh)] overflow-y-auto gi-editor-scroll z-30 p-1 rounded-[11px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)]/95 backdrop-blur-xl shadow-[var(--gi-editor-sheet-shadow)]"
        >
          <For each={props.items}>
            {(item) => (
              <>
                <Show when={item.dividerBefore}>
                  <div class="my-1 border-t border-[var(--gi-editor-separator)]" />
                </Show>
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    setOpen(false);
                    item.onClick();
                  }}
                  class={[
                    "w-full px-2.5 py-1.5 rounded-[7px] text-left text-[12px] font-medium flex items-center gap-2 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed",
                    item.tone === "danger"
                      ? "text-[var(--gi-editor-danger-text)] hover:bg-[var(--gi-editor-danger-soft)]"
                      : item.tone === "accent"
                        ? "text-[var(--gi-editor-accent-text)] hover:bg-[var(--gi-editor-accent-soft)]"
                        : "text-[var(--gi-editor-text)] hover:bg-[var(--gi-editor-control-bg)]",
                  ]}
                >
                  <Show when={item.icon}>
                    <span class="shrink-0">{item.icon}</span>
                  </Show>
                  <span class="truncate">{item.label}</span>
                </button>
              </>
            )}
          </For>
          <Show when={props.footer}>
            <div class="mt-1 pt-1.5 border-t border-[var(--gi-editor-separator)] px-2 py-1 space-y-2">
              {props.footer}
            </div>
          </Show>
        </div>
      </Show>
    </div>
  );
}

export function RawJsonEditor(props: {
  value: unknown;
  onChange: (value: unknown) => void;
  rows?: number;
}) {
  const t = useEditorTranslator();
  const formattedProp = () => JSON.stringify(props.value, null, 2) ?? "null";
  const [draftText, setDraftText] = createSignal(formattedProp());
  const [parseError, setParseError] = createSignal<string | null>(null);
  const [focused, setFocused] = createSignal(false);

  createEffect(
    () => [formattedProp(), focused(), parseError()] as const,
    ([next, isFocused, err]) => {
      if (!isFocused && err === null) {
        setDraftText(next);
      }
    },
  );

  const handleInput = (text: string) => {
    setDraftText(text);
    try {
      const parsed = JSON.parse(text) as unknown;
      setParseError(null);
      props.onChange(parsed);
    } catch (error) {
      setParseError(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div class="space-y-1.5">
      <textarea
        rows={props.rows ?? 8}
        value={draftText()}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onInput={(e) => handleInput(e.currentTarget.value)}
        aria-invalid={parseError() ? "true" : undefined}
        class={[
          "w-full p-2.5 rounded-[8px] border bg-[var(--gi-editor-input-bg)] font-mono text-[12px] leading-relaxed focus:outline-none focus:ring-2",
          parseError()
            ? "border-[var(--gi-editor-danger)] focus:ring-[var(--gi-editor-danger-ring)]"
            : "border-[var(--gi-editor-border)] focus:ring-[var(--gi-editor-accent-ring)]",
        ]}
      />
      <Show when={parseError()}>
        {(err) => (
          <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[7px] bg-[var(--gi-editor-danger-soft)] border border-[var(--gi-editor-danger-ring)] text-[11px] text-[var(--gi-editor-danger-text)]">
            <span class="truncate font-mono">{err()}</span>
            <button
              type="button"
              onClick={() => {
                setParseError(null);
                setDraftText(formattedProp());
              }}
              class="shrink-0 font-semibold underline cursor-pointer"
            >
              {t("jsonRevert")}
            </button>
          </div>
        )}
      </Show>
    </div>
  );
}

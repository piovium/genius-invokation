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

import { Show, children, createSignal, untrack } from "solid-js";
import type { JSX } from "@solidjs/web";
import { ChevronRightIcon } from "./Icons";

export function InspectorHeader(props: {
  title: string;
  subtitle?: string;
  actions?: JSX.Element;
  flushTop?: boolean;
}) {
  const resolvedActions = children(() => props.actions);

  return (
    <div
      class={[
        "gi-inspector-header sticky top-0 z-10 py-2.5 bg-[var(--gi-editor-inspector-bg)]/90 backdrop-blur-md border-b border-[var(--gi-editor-separator)]/60 flex items-start justify-between gap-3",
        props.flushTop !== false ? "gi-inspector-header-flush" : "",
      ]}
    >
      <div class="min-w-0">
        <h2 class="gi-inspector-title text-[17px] font-semibold leading-snug text-[var(--gi-editor-text)] truncate">
          {props.title}
        </h2>
        <Show when={props.subtitle}>
          <p class="mt-0.5 text-[12px] text-[var(--gi-editor-text-secondary)] leading-relaxed">
            {props.subtitle}
          </p>
        </Show>
      </div>
      <Show when={resolvedActions()}>
        {(actions) => (
          <div class="flex shrink-0 items-center gap-1.5">{actions()}</div>
        )}
      </Show>
    </div>
  );
}

export function GroupedSection(props: {
  title?: string;
  description?: string;
  headerRight?: JSX.Element;
  surface?: "card" | "subtle";
  children: JSX.Element;
  class?: string;
}) {
  const resolvedHeaderRight = children(() => props.headerRight);

  return (
    <section class={["space-y-1.5", props.class]}>
      <Show when={props.title || props.description || resolvedHeaderRight()}>
        <div class="flex items-center justify-between gap-2 px-1">
          <div class="min-w-0">
            <Show when={props.title}>
              <h3 class="gi-inspector-section-title text-[12px] font-semibold text-[var(--gi-editor-text-secondary)]">
                {props.title}
              </h3>
            </Show>
            <Show when={props.description}>
              <p class="mt-0.5 text-[11px] text-[var(--gi-editor-text-tertiary)]">
                {props.description}
              </p>
            </Show>
          </div>
          <Show when={resolvedHeaderRight()}>
            {(headerRight) => <div class="shrink-0">{headerRight()}</div>}
          </Show>
        </div>
      </Show>
      <div
        class={[
          "gi-grouped-card rounded-[10px] px-3 py-1.5",
          props.surface === "subtle"
            ? "bg-[var(--gi-editor-zone-bg)]"
            : "border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)]",
        ]}
      >
        {props.children}
      </div>
    </section>
  );
}

export function DisclosureSection(props: {
  title: string;
  summary?: string;
  defaultOpen?: boolean;
  children: JSX.Element;
  class?: string;
}) {
  const [open, setOpen] = createSignal(untrack(() => props.defaultOpen ?? false));

  return (
    <section class={["space-y-1.5", props.class]}>
      <button
        type="button"
        aria-expanded={open() ? "true" : "false"}
        onClick={() => setOpen((prev) => !prev)}
        class="w-full flex items-center justify-between gap-2 px-1 py-0.5 text-left cursor-pointer group"
      >
        <div class="flex items-center gap-1.5 min-w-0">
          <ChevronRightIcon
            class={[
              "w-3 h-3 text-[var(--gi-editor-text-tertiary)] transition-transform duration-150",
              open() ? "rotate-90" : "",
            ]}
          />
          <span class="gi-inspector-section-title text-[12px] font-semibold text-[var(--gi-editor-text-secondary)] group-hover:text-[var(--gi-editor-text)] transition-colors">
            {props.title}
          </span>
        </div>
        <Show when={props.summary}>
          <span class="text-[11px] text-[var(--gi-editor-text-tertiary)] gi-tabular">
            {props.summary}
          </span>
        </Show>
      </button>
      <Show when={open()}>
        <div class="gi-disclosure-enter gi-grouped-card rounded-[10px] border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] px-3 py-1.5">
          {props.children}
        </div>
      </Show>
    </section>
  );
}

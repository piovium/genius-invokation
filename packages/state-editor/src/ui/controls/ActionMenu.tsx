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

import { For, Show, children, createEffect, createMemo, createSignal } from "solid-js";
import { Portal, type JSX } from "@solidjs/web";
import { useEditorTranslator } from "../../context";
import { MoreHorizontalIcon } from "../Icons";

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
  const [pendingFocus, setPendingFocus] = createSignal<"first" | "last" | null>(
    null,
  );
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

  const resolvedFooter = children(() => props.footer);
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

  const focusMenuItem = (target: "first" | "last") => {
    const items = Array.from(
      menuRef?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled)',
      ) ?? [],
    );
    if (items.length > 0) {
      items[target === "last" ? items.length - 1 : 0].focus();
    }
  };

  const openMenu = (focusTarget?: "first" | "last") => {
    if (!triggerRef) {
      return;
    }
    // Portal inside the active top-layer dialog (if any) or .gi-state-editor so CSS theme tokens stay in scope.
    const host = (triggerRef.closest("dialog[open]") ??
      triggerRef.closest(".gi-state-editor")) as HTMLElement | null;
    setMountHost(host);
    setCoords(resolveCoords(host));
    setPendingFocus(focusTarget ?? null);
    setOpen(true);
  };

  createEffect(open, (isOpen) => {
    if (!isOpen) {
      return;
    }
    const target = pendingFocus();
    if (target) {
      setPendingFocus(null);
      queueMicrotask(() => focusMenuItem(target));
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
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef?.focus();
        return;
      }
      if (event.key === "Tab") {
        setOpen(false);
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
      if (!(event.target instanceof Node)) {
        return;
      }
      if (menuRef?.contains(event.target)) {
        return;
      }
      if (event.target === document || event.target.contains(triggerRef)) {
        setOpen(false);
      }
    };
    const onResize = () => setOpen(false);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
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
            ref={(el) => {
              menuRef = el;
            }}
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
              "z-50 min-w-[11.5rem] max-w-[min(18rem,calc(100vw-1rem))] max-h-[min(22rem,calc(100dvh-2rem))] overflow-y-auto gi-editor-scroll rounded-[12px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)]/96 backdrop-blur-xl shadow-[var(--gi-editor-sheet-shadow)] p-1.5 space-y-0.5",
              coords().dropUp ? "gi-popover-enter-up" : "gi-popover-enter",
            ]}
          >
            <For each={props.items} keyed={false}>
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
            <Show when={resolvedFooter()}>
              {(footer) => footer()}
            </Show>
          </div>
        </Portal>
      </Show>
    </div>
  );
}

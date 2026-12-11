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
  createContext,
  createUniqueId,
  onSettled,
  useContext,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import { useEditorTranslator } from "../context";
import { Button } from "./Controls";
import { CloseIcon } from "./Icons";

export interface ModalEntry {
  readonly id: string;
  readonly component: () => JSX.Element;
}

const ModalContext = createContext<{ close: () => void }>();

export function useModalContext() {
  const ctx = useContext(ModalContext);
  if (!ctx) {
    throw new Error("useModalContext must be used inside ModalHost");
  }
  return ctx;
}

export function ModalHost(props: {
  modals: readonly ModalEntry[];
  onClose: (id: string) => void;
}) {
  return (
    <For each={props.modals}>
      {(entry) => (
        <ModalContext value={{ close: () => props.onClose(entry.id) }}>
          {entry.component()}
        </ModalContext>
      )}
    </For>
  );
}

export function Modal(props: {
  title: string;
  subtitle?: string;
  size?: "sm" | "md" | "lg";
  children: JSX.Element;
  footer?: JSX.Element;
}) {
  const { close } = useModalContext();
  const t = useEditorTranslator();
  const titleId = createUniqueId();
  const subtitleId = createUniqueId();
  let dialogRef!: HTMLDialogElement;

  onSettled(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (!dialogRef.hasAttribute("tabindex")) {
      dialogRef.setAttribute("tabindex", "-1");
    }
    if (!dialogRef.open) {
      dialogRef.showModal();
    }
    queueMicrotask(() => {
      if (!dialogRef.isConnected) {
        return;
      }
      const preferred =
        dialogRef.querySelector<HTMLElement>("[data-modal-autofocus]") ??
        dialogRef.querySelector<HTMLElement>("[autofocus]");
      (preferred ?? dialogRef).focus();
    });
    const onCancel = (e: Event) => {
      e.preventDefault();
      close();
    };
    const onBackdropClick = (e: MouseEvent) => {
      if (e.target === dialogRef) {
        close();
      }
    };
    dialogRef.addEventListener("cancel", onCancel);
    dialogRef.addEventListener("click", onBackdropClick);
    return () => {
      dialogRef.removeEventListener("cancel", onCancel);
      dialogRef.removeEventListener("click", onBackdropClick);
      if (dialogRef.open) {
        dialogRef.close();
      }
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  });

  const sizeClass = () =>
    props.size === "lg"
      ? "gi-editor-sheet-lg"
      : props.size === "sm"
        ? "gi-editor-sheet-sm"
        : "gi-editor-sheet-md";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={props.subtitle ? subtitleId : undefined}
      class={["gi-editor-sheet focus:outline-none", sizeClass()]}
    >
      <div class="flex items-start justify-between gap-4 px-5 py-3.5 border-b border-[var(--gi-editor-separator)] bg-[var(--gi-editor-toolbar)] backdrop-blur-xl shrink-0">
        <div class="min-w-0">
          <h2 id={titleId} class="text-[15px] font-semibold leading-snug tracking-[-0.01em]">
            {props.title}
          </h2>
          <Show when={props.subtitle}>
            <p id={subtitleId} class="text-[12px] text-[var(--gi-editor-text-secondary)] mt-0.5">
              {props.subtitle}
            </p>
          </Show>
        </div>
        <Button
          size="sm"
          variant="subtle"
          onClick={close}
          aria-label={t("close")}
          title={t("close")}
          class="shrink-0 w-7 !px-0 rounded-full"
        >
          <CloseIcon />
        </Button>
      </div>

      <div class="p-5 overflow-y-auto gi-editor-scroll flex-1 min-h-0">
        {props.children}
      </div>

      <Show when={props.footer}>
        <div class="px-5 py-3 border-t border-[var(--gi-editor-separator)] bg-[var(--gi-editor-surface-subtle)] flex flex-wrap items-center justify-end gap-2 shrink-0">
          {props.footer}
        </div>
      </Show>
    </dialog>
  );
}

export function ConfirmModal(props: {
  title: string;
  message: string;
  confirmLabel?: string;
  confirmTone?: "primary" | "danger";
  onConfirm?: () => void;
  cancelLabel?: string;
  hideCancel?: boolean;
}) {
  const { close } = useModalContext();
  const t = useEditorTranslator();
  const isDanger = () => props.confirmTone === "danger";

  return (
    <Modal
      title={props.title}
      size="sm"
      footer={
        <>
          <Show when={!props.hideCancel}>
            <Button
              autofocus={isDanger()}
              data-modal-autofocus={isDanger() ? "true" : undefined}
              onClick={close}
            >
              {props.cancelLabel ?? t("cancel")}
            </Button>
          </Show>
          <Button
            autofocus={!isDanger()}
            data-modal-autofocus={!isDanger() ? "true" : undefined}
            variant={isDanger() ? "dangerSolid" : "primary"}
            onClick={() => {
              props.onConfirm?.();
              close();
            }}
          >
            {props.confirmLabel ?? t("confirm")}
          </Button>
        </>
      }
    >
      <p class="text-[13px] leading-relaxed text-[var(--gi-editor-text-secondary)] whitespace-pre-wrap">
        {props.message}
      </p>
    </Modal>
  );
}

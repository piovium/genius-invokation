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
  Show,
  children,
  createContext,
  createUniqueId,
  onSettled,
  useContext,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import { useEditorTranslator } from "../context";
import { Button } from "./Controls";
import { CloseIcon } from "./Icons";

export interface ModalContextValue {
  removeSelf: () => void;
  close?: () => void;
}

const ModalContext = createContext<ModalContextValue>({
  removeSelf: () => {},
});

export const ModalContextProvider = ModalContext;

export function useModalContext(): ModalContextValue {
  return useContext(ModalContext);
}

export interface ModalProps {
  ref?: HTMLDialogElement | ((el: HTMLDialogElement) => void);
  title: string;
  description?: string;
  size?: "sm" | "md" | "lg";
  dismissOnBackdrop?: boolean;
  allowUndo?: boolean;
  footer?: JSX.Element;
  children: JSX.Element;
  onClose?: () => void;
}

export function Modal(props: ModalProps) {
  const parentCtx = useContext(ModalContext);
  const t = useEditorTranslator();
  const titleId = createUniqueId();
  const descId = createUniqueId();
  let dialogRef!: HTMLDialogElement;
  let pointerDownOnBackdrop = false;

  const resolvedFooter = children(() => props.footer);
  const closeDialog = () => {
    if (dialogRef?.open) {
      dialogRef.close();
    }
  };

  const sizeClass = () => {
    switch (props.size) {
      case "sm":
        return "gi-editor-sheet-sm";
      case "lg":
        return "gi-editor-sheet-lg";
      default:
        return "gi-editor-sheet-md";
    }
  };

  const handleClose = () => {
    props.onClose?.();
    parentCtx.removeSelf();
  };

  const handlePointerDown = (event: PointerEvent) => {
    pointerDownOnBackdrop = event.target === dialogRef;
  };

  const handleClick = (event: MouseEvent) => {
    const dismissBackdrop =
      props.dismissOnBackdrop !== false &&
      pointerDownOnBackdrop &&
      event.target === dialogRef;
    pointerDownOnBackdrop = false;
    if (
      dismissBackdrop ||
      (event.target instanceof Element &&
        event.target.closest("[data-close-dialog]"))
    ) {
      dialogRef.close();
    }
  };

  onSettled(() => {
    if (dialogRef.isConnected && !dialogRef.open) {
      dialogRef.showModal();
    }
    return () => {
      if (dialogRef?.open) {
        dialogRef.close();
      }
    };
  });

  return (
    <dialog
      ref={(el) => {
        dialogRef = el;
        if (typeof props.ref === "function") {
          props.ref(el);
        }
      }}
      aria-labelledby={titleId}
      aria-describedby={props.description ? descId : undefined}
      data-allow-undo={props.allowUndo ? "true" : undefined}
      class={["gi-editor-sheet", sizeClass()]}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      onClose={handleClose}
    >
      <div class="shrink-0 z-10 flex items-start justify-between gap-4 border-b border-[var(--gi-editor-separator)] bg-[var(--gi-editor-toolbar)] px-4 py-3 sm:px-5 sm:py-3.5 backdrop-blur-md">
        <div class="min-w-0">
          <h2
            id={titleId}
            class="text-[16px] font-semibold text-[var(--gi-editor-text)] truncate"
          >
            {props.title}
          </h2>
          <Show when={props.description}>
            <p
              id={descId}
              class="mt-0.5 text-[12px] text-[var(--gi-editor-text-secondary)]"
            >
              {props.description}
            </p>
          </Show>
        </div>
        <button
          type="button"
          data-close-dialog
          aria-label={t("close")}
          title={t("close")}
          class="w-7 h-7 shrink-0 rounded-full flex items-center justify-center bg-[var(--gi-editor-control-bg)] text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-control-hover)] hover:text-[var(--gi-editor-text)] transition cursor-pointer"
        >
          <CloseIcon class="w-3.5 h-3.5" />
        </button>
      </div>

      <ModalContextProvider
        value={{
          removeSelf: parentCtx.removeSelf,
          close: closeDialog,
        }}
      >
        <div class="flex-1 min-h-0 overflow-y-auto gi-editor-scroll p-4 sm:p-5">
          {props.children}
        </div>
      </ModalContextProvider>

      <Show when={resolvedFooter()}>
        {(footer) => (
          <div class="shrink-0 z-10 border-t border-[var(--gi-editor-separator)] bg-[var(--gi-editor-toolbar)] px-4 py-2.5 sm:px-5 sm:py-3 backdrop-blur-md">
            {footer()}
          </div>
        )}
      </Show>
    </dialog>
  );
}

export function ConfirmModal(props: {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  tone?: "danger" | "primary";
  showCancel?: boolean;
  onConfirm?: () => void;
  onCancel?: () => void;
}) {
  const t = useEditorTranslator();

  let confirmed = false;
  const focusConfirm = () =>
    props.showCancel === false || props.tone === "primary";

  return (
    <Modal
      size="sm"
      title={props.title}
      dismissOnBackdrop={false}
      onClose={() => {
        if (!confirmed) {
          props.onCancel?.();
        }
      }}
      footer={
        <div class="flex justify-end gap-2">
          <Show when={props.showCancel !== false}>
            <Button
              autofocus={!focusConfirm() ? true : undefined}
              data-close-dialog
            >
              {props.cancelText ?? t("cancel")}
            </Button>
          </Show>
          <Button
            variant={props.tone === "primary" ? "primary" : "danger"}
            autofocus={focusConfirm() ? true : undefined}
            data-close-dialog
            onClick={() => {
              confirmed = true;
              props.onConfirm?.();
            }}
          >
            {props.confirmText ?? t("confirm")}
          </Button>
        </div>
      }
    >
      <p class="text-[13px] leading-relaxed text-[var(--gi-editor-text-secondary)] m-0">
        {props.message}
      </p>
    </Modal>
  );
}

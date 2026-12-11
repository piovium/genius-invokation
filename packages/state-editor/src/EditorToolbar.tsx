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
  type Accessor,
  type Setter,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import { useStateEditorContext } from "./context";
import type { Locale } from "./i18n";
import { SnapshotModal } from "./inspector/modals/SnapshotModal";
import { AttachmentDetailModal } from "./inspector/modals/AttachmentDetailModal";
import { EntityDetailModal } from "./inspector/modals/EntityDetailModal";
import { ExtensionModal } from "./inspector/modals/ExtensionModal";
import { ShortcutsModal } from "./inspector/modals/ShortcutsModal";
import type {
  EditorEntityArea,
  EditorThemeMode,
  ValidationIssue,
  ValidationIssueTarget,
} from "./state/types";
import { validateGameState } from "./state/validator";
import {
  ActionMenu,
  Button,
  SegmentedControl,
  type ActionMenuItem,
} from "./ui/Controls";
import {
  CodeIcon,
  LinkIcon,
  NextRoundIcon,
  RedoIcon,
  SwapIcon,
  UndoIcon,
} from "./ui/Icons";

export interface EditorToolbarProps {
  readonly children?: JSX.Element;
  readonly fixedLocale?: Locale;
  readonly theme: Accessor<EditorThemeMode>;
  readonly setTheme: (theme: EditorThemeMode) => void;
  readonly issues: Accessor<readonly ValidationIssue[]>;
  readonly formValid: Accessor<boolean>;
  readonly showIssuesPopover: Accessor<boolean>;
  readonly setShowIssuesPopover: Setter<boolean>;
  readonly onSwapPlayers: () => void;
  readonly onPrepareNewRound: () => void;
  readonly onSubmit: () => void;
}

export function EditorToolbar(props: EditorToolbarProps) {
  const {
    catalog,
    updateState,
    openModal,
    locale,
    setLocale,
    t,
    undo,
    redo,
    canUndo,
    canRedo,
    isDirty,
    resetToInitial,
    selectSection,
    copyShareLink,
  } = useStateEditorContext();

  let validationAnchorRef!: HTMLDivElement;

  createEffect(
    () => props.showIssuesPopover(),
    (open) => {
      if (!open) {
        return;
      }
      const onPointerDown = (event: PointerEvent) => {
        if (
          validationAnchorRef &&
          event.target instanceof Node &&
          !validationAnchorRef.contains(event.target)
        ) {
          props.setShowIssuesPopover(false);
        }
      };
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          props.setShowIssuesPopover(false);
        }
      };
      window.addEventListener("pointerdown", onPointerDown);
      window.addEventListener("keydown", onKeyDown, true);
      return () => {
        window.removeEventListener("pointerdown", onPointerDown);
        window.removeEventListener("keydown", onKeyDown, true);
      };
    },
  );

  type IssueRepair = NonNullable<ValidationIssue["repair"]>;

  const repairableRepairs = createMemo(() =>
    props
      .issues()
      .map((issue) => issue.repair)
      .filter(
        (repair): repair is IssueRepair => typeof repair === "function",
      ),
  );

  const fixAllIssues = () => {
    if (repairableRepairs().length === 0) {
      return;
    }
    const activeCatalog = catalog();
    const activeLocale = locale();
    updateState((draft) => {
      let appliedAny = false;
      for (let pass = 0; pass < 8; pass += 1) {
        const repairs = validateGameState(
          draft,
          activeCatalog,
          t,
          activeLocale,
        )
          .map((issue) => issue.repair)
          .filter(
            (repair): repair is IssueRepair => typeof repair === "function",
          );
        if (repairs.length === 0) {
          break;
        }
        repairs.forEach((repair) => {
          repair(draft);
          appliedAny = true;
        });
      }
      if (!appliedAny) {
        return false;
      }
    });
  };

  const openIssueTarget = (target: ValidationIssueTarget) => {
    switch (target.kind) {
      case "entity": {
        const area: EditorEntityArea =
          target.listTarget.kind === "characterEntities"
            ? "characterEntities"
            : target.listTarget.area;
        openModal(() => (
          <EntityDetailModal area={area} entityId={target.entityId} />
        ));
        return;
      }
      case "attachment":
        openModal(() => (
          <AttachmentDetailModal attachmentId={target.attachmentId} />
        ));
        return;
      case "extension":
        openModal(() => <ExtensionModal extensionId={target.extensionId} />);
        return;
    }
  };

  const themeOptions = createMemo(() => [
    { value: "system" as const, label: t("themeAuto") },
    { value: "light" as const, label: t("themeLight") },
    { value: "dark" as const, label: t("themeDark") },
  ]);

  const localeOptions = createMemo(() => [
    { value: "zh-CN" as const, label: t("localeZh") },
    { value: "en" as const, label: t("localeEn") },
  ]);

  const menuItems = createMemo<ActionMenuItem[]>(() => [
    {
      label: t("swapPlayers"),
      icon: <SwapIcon class="w-3.5 h-3.5" />,
      onClick: () => props.onSwapPlayers(),
    },
    {
      label: t("prepareNewRound"),
      icon: <NextRoundIcon class="w-3.5 h-3.5" />,
      onClick: () => props.onPrepareNewRound(),
    },
    ...(copyShareLink
      ? [
          {
            label: t("copyShareLink"),
            icon: <LinkIcon class="w-3.5 h-3.5" />,
            onClick: () => {
              void copyShareLink();
            },
          },
        ]
      : []),
    {
      label: t("openSnapshotModal"),
      icon: <CodeIcon class="w-3.5 h-3.5" />,
      onClick: () => openModal(() => <SnapshotModal />),
    },
    {
      label: t("openShortcutsModal"),
      onClick: () => openModal(() => <ShortcutsModal />),
    },
    {
      label: t("resetToInitial"),
      tone: "danger",
      dividerBefore: true,
      disabled: !isDirty(),
      onClick: resetToInitial,
    },
  ]);

  return (
    <header class="gi-editor-toolbar relative z-20 flex-none min-h-[44px] border-b border-[var(--gi-editor-separator)] bg-[var(--gi-editor-toolbar)] backdrop-blur-md px-3 py-1.5 sm:px-4">
      <div class="flex items-center justify-between gap-2 min-w-0">
        <div class="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <Show when={props.children}>
            <div class="flex items-center gap-1.5 shrink-0">
              {props.children}
              <div
                aria-hidden="true"
                class="h-4 w-px bg-[var(--gi-editor-separator)]"
              />
            </div>
          </Show>

          <h1 class="gi-editor-title flex items-center gap-1.5 text-[14px] sm:text-[15px] font-semibold text-[var(--gi-editor-text)] whitespace-nowrap m-0 truncate">
            <span>{t("editorTitle")}</span>
            <Show when={isDirty()}>
              <span
                aria-hidden="true"
                class="w-1.5 h-1.5 rounded-full bg-[var(--gi-editor-accent)] shrink-0"
              />
            </Show>
          </h1>

          <div
            aria-hidden="true"
            class="h-4 w-px bg-[var(--gi-editor-separator)] mx-0.5"
          />

          <div class="flex items-center gap-0.5 shrink-0">
            <Button
              size="sm"
              variant="subtle"
              disabled={!canUndo()}
              onClick={undo}
              aria-label={t("undo")}
              title={t("undoTooltip")}
              class="!px-1.5"
            >
              <UndoIcon class="w-3.5 h-3.5" />
            </Button>
            <Button
              size="sm"
              variant="subtle"
              disabled={!canRedo()}
              onClick={redo}
              aria-label={t("redo")}
              title={t("redoTooltip")}
              class="!px-1.5"
            >
              <RedoIcon class="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>

        <div class="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <Show when={props.issues().length > 0 || !props.formValid()}>
            <div ref={validationAnchorRef} class="gi-editor-validation-anchor">
              <button
                type="button"
                aria-expanded={props.showIssuesPopover() ? "true" : "false"}
                aria-haspopup="dialog"
                onClick={() => props.setShowIssuesPopover((prev) => !prev)}
                class="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--gi-editor-danger)]/35 bg-[var(--gi-editor-danger-soft)] px-2.5 py-1 text-[12px] font-medium text-[var(--gi-editor-danger-text)] cursor-pointer hover:opacity-90 transition gi-tabular"
              >
                <span>
                  {props.issues().length > 0
                    ? t("validationIssuesCount", {
                        count: props.issues().length,
                      })
                    : t("validationFormIncomplete")}
                </span>
              </button>

              <Show when={props.showIssuesPopover()}>
                <div class="gi-editor-validation-popover gi-popover-enter max-h-[min(20rem,calc(100dvh-5rem))] overflow-y-auto rounded-[12px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)] shadow-[var(--gi-editor-sheet-shadow)] p-2 space-y-1 z-30 gi-editor-scroll">
                  <div class="flex items-center justify-between gap-2 px-2 py-1">
                    <span class="text-[11px] font-semibold text-[var(--gi-editor-text-secondary)]">
                      {t("validationPopoverTitle")}
                    </span>
                    <Show when={repairableRepairs().length >= 2}>
                      <button
                        type="button"
                        onClick={fixAllIssues}
                        class="shrink-0 px-2 py-0.5 rounded-[6px] border border-[var(--gi-editor-accent)]/35 bg-[var(--gi-editor-accent-soft)] text-[11px] font-medium text-[var(--gi-editor-accent-text)] hover:opacity-90 cursor-pointer transition"
                      >
                        {t("fixAll")}
                      </button>
                    </Show>
                  </div>
                  <Show when={!props.formValid() && props.issues().length === 0}>
                    <div class="px-2 py-1.5 text-[12px] text-[var(--gi-editor-danger-text)]">
                      {t("validationFormInvalidHint")}
                    </div>
                  </Show>
                  <For each={props.issues()}>
                    {(issue) => (
                      <div class="flex items-center gap-1 rounded-[8px] hover:bg-[var(--gi-editor-danger-soft)] transition pr-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (issue.section) {
                              selectSection(issue.section);
                            }
                            props.setShowIssuesPopover(false);
                            if (issue.target) {
                              openIssueTarget(issue.target);
                            }
                          }}
                          class="flex-1 min-w-0 text-left px-2.5 py-1.5 text-[12px] text-[var(--gi-editor-danger-text)] cursor-pointer"
                        >
                          {issue.message}
                        </button>
                        <Show when={issue.repair}>
                          {(repair) => (
                            <button
                              type="button"
                              onClick={() =>
                                updateState((draft) => repair()(draft))
                              }
                              class="shrink-0 px-2 py-0.5 rounded-[6px] border border-[var(--gi-editor-accent)]/35 bg-[var(--gi-editor-accent-soft)] text-[11px] font-medium text-[var(--gi-editor-accent-text)] hover:opacity-90 cursor-pointer transition"
                            >
                              {t("quickFix")}
                            </button>
                          )}
                        </Show>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </div>
          </Show>

          <ActionMenu
            items={menuItems()}
            ariaLabel={t("moreActions")}
            footer={
              <div class="pt-1 mt-1 border-t border-[var(--gi-editor-separator)] px-2 py-1.5 space-y-2">
                <div class="flex items-center justify-between gap-3">
                  <span class="text-[11px] font-medium text-[var(--gi-editor-text-secondary)]">
                    {t("appearance")}
                  </span>
                  <SegmentedControl
                    size="sm"
                    value={props.theme()}
                    options={themeOptions()}
                    onChange={props.setTheme}
                  />
                </div>
                <Show when={!props.fixedLocale}>
                  <div class="flex items-center justify-between gap-3">
                    <span class="text-[11px] font-medium text-[var(--gi-editor-text-secondary)]">
                      {t("language")}
                    </span>
                    <SegmentedControl
                      size="sm"
                      value={locale()}
                      options={localeOptions()}
                      onChange={setLocale}
                    />
                  </div>
                </Show>
              </div>
            }
          />

          <Button
            variant="primary"
            size="sm"
            disabled={!props.formValid() || props.issues().length > 0}
            onClick={() => props.onSubmit()}
          >
            {t("done")}
          </Button>
        </div>
      </div>
    </header>
  );
}

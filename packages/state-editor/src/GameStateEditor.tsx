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
  createMemo,
  createSignal,
  omit,
  onSettled,
  reconcile,
  snapshot,
  untrack,
} from "solid-js";
import { createStore } from "solid-js";
import type { ComponentProps, JSX } from "@solidjs/web";
import type { GameState } from "@gi-tcg/core";
import type { Draft } from "immer";
import { BoardCanvas } from "./board/BoardCanvas";
import { StateEditorContext } from "./context";
import {
  createTranslator,
  formatValidationIssue,
  persistLocale,
  readStoredOrDefaultLocale,
  type Locale,
  type Translator,
} from "./i18n";
import { CardCollectionInspector } from "./inspector/CardCollectionInspector";
import { CharacterInspector } from "./inspector/CharacterInspector";
import { DeckImportInspector } from "./inspector/DeckImportInspector";
import { DiceInspector } from "./inspector/DiceInspector";
import { EntityAreaInspector } from "./inspector/EntityAreaInspector";
import { GlobalInspector } from "./inspector/GlobalInspector";
import { PlayerInfoInspector } from "./inspector/PlayerInfoInspector";
import { buildEditorCatalog } from "./state/catalog";
import {
  applyEditorCommand,
  getCommandCoalesceKey,
  type DispatchEditorCommand,
} from "./state/commands";
import { cloneGameState, createDefaultGameState } from "./state/factory";
import {
  canRedoHistory,
  canUndoHistory,
  commitHistory,
  createEditorHistory,
  redoHistory,
  undoHistory,
} from "./state/history";
import type { EditorSection, EditorThemeMode } from "./state/types";
import { validateState } from "./state/validator";
import { Button, SegmentedControl } from "./ui/Controls";
import { RedoIcon, UndoIcon } from "./ui/Icons";
import { ModalContextProvider } from "./ui/Modal";

export interface GameStateEditorProps
  extends Omit<ComponentProps<"div">, "onSubmit"> {
  initialValue?: GameState;
  locale?: Locale;
  onSubmit: (state: GameState) => void;
}

const THEME_STORAGE_KEY = "gi-tcg-state-editor-theme";
const MAX_HISTORY_SIZE = 50;

function readStoredTheme(): EditorThemeMode {
  if (typeof window === "undefined") {
    return "system";
  }
  const value = window.localStorage?.getItem(THEME_STORAGE_KEY);
  if (value === "light" || value === "dark" || value === "system") {
    return value;
  }
  return "system";
}

function renderInspector(
  section: EditorSection,
  hasInitialValue: boolean,
  onSelectSection: (section: EditorSection) => void,
): JSX.Element {
  switch (section.kind) {
    case "global":
      return <GlobalInspector hasInitialValue={hasInitialValue} />;
    case "pile":
      return <CardCollectionInspector who={section.who} area="pile" />;
    case "hands":
      return <CardCollectionInspector who={section.who} area="hands" />;
    case "character":
      return (
        <CharacterInspector
          who={section.who}
          characterIndex={section.characterIndex}
          onSelectSection={onSelectSection}
        />
      );
    case "supports":
      return <EntityAreaInspector who={section.who} area="supports" />;
    case "summons":
      return <EntityAreaInspector who={section.who} area="summons" />;
    case "combatStatuses":
      return <EntityAreaInspector who={section.who} area="combatStatuses" />;
    case "dice":
      return <DiceInspector who={section.who} />;
    case "playerInfo":
      return <PlayerInfoInspector who={section.who} />;
    case "deckImport":
      return <DeckImportInspector who={section.who} />;
  }
}

function registerKeydownDisposable(
  stack: DisposableStack,
  handler: (event: KeyboardEvent) => void,
) {
  window.addEventListener("keydown", handler);
  stack.defer(() => window.removeEventListener("keydown", handler));
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export function GameStateEditor(props: GameStateEditorProps) {
  const rest = omit(
    props,
    "initialValue",
    "locale",
    "onSubmit",
    "children",
    "class",
  );
  const hasInitialValue = untrack(() => Boolean(props.initialValue));
  const initialState =
    untrack(() => props.initialValue) ?? createDefaultGameState();

  const [state, setState] = createStore(initialState);
  const [internalLocale, setInternalLocale] = createSignal<Locale>(
    readStoredOrDefaultLocale(),
  );
  const locale = createMemo(() => props.locale ?? internalLocale());
  const setLocale = (next: Locale) => {
    setInternalLocale(next);
    persistLocale(next);
  };
  const translator = createMemo(() => createTranslator(locale()));
  const t: Translator = (key, params) => translator()(key, params);

  const catalog = createMemo(() => buildEditorCatalog(state, locale()));
  const [selectedSection, setSelectedSection] = createSignal<EditorSection>({
    kind: "global",
  });
  const [modalStack, setModalStack] = createSignal<(() => JSX.Element)[]>([]);
  const [theme, setThemeSignal] = createSignal<EditorThemeMode>(
    readStoredTheme(),
  );
  const [history, setHistory] = createSignal(
    createEditorHistory(cloneGameState(initialState), MAX_HISTORY_SIZE),
  );
  const [showIssuesPopover, setShowIssuesPopover] = createSignal(false);

  const validation = createMemo(() => validateState(state, catalog()));
  const issues = createMemo(() => {
    const result = validation();
    return result.ok ? [] : result.errors;
  });
  const [formValid, setFormValid] = createSignal(true);
  let formRef!: HTMLFormElement;

  const setTheme = (next: EditorThemeMode) => {
    setThemeSignal(next);
    if (typeof window !== "undefined") {
      window.localStorage?.setItem(THEME_STORAGE_KEY, next);
    }
  };

  const refreshFormValidity = () => {
    if (formRef) {
      setFormValid(formRef.checkValidity());
    }
  };

  onSettled(() => queueMicrotask(refreshFormValidity));

  const dispatch: DispatchEditorCommand = (command) => {
    setState((draft) => {
      applyEditorCommand(draft as Draft<GameState>, command);
    });
    const nextPresent = cloneGameState(snapshot(state));
    setHistory((prev) =>
      commitHistory(prev, nextPresent, {
        coalesceKey: getCommandCoalesceKey(command),
        now: Date.now(),
      }),
    );
    queueMicrotask(refreshFormValidity);
  };

  const canUndo = () => canUndoHistory(history());
  const canRedo = () => canRedoHistory(history());

  const undo = () => {
    const result = undoHistory(history());
    if (!result) {
      return;
    }
    setHistory(result);
    const restored = cloneGameState(result.present);
    setState((draft) => {
      reconcile(restored)(draft);
    });
    queueMicrotask(refreshFormValidity);
  };

  const redo = () => {
    const result = redoHistory(history());
    if (!result) {
      return;
    }
    setHistory(result);
    const restored = cloneGameState(result.present);
    setState((draft) => {
      reconcile(restored)(draft);
    });
    queueMicrotask(refreshFormValidity);
  };

  onSettled(() => {
    const stack = new DisposableStack();
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) {
        return;
      }
      if (!(event.metaKey || event.ctrlKey)) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        undo();
      } else if ((key === "z" && event.shiftKey) || key === "y") {
        event.preventDefault();
        redo();
      }
    };
    registerKeydownDisposable(stack, onKeyDown);
    return () => stack.dispose();
  });

  const openModal = (modalCode: () => JSX.Element) => {
    function Wrapper() {
      return (
        <ModalContextProvider
          value={{
            removeSelf: () => {
              setModalStack((stack) => stack.filter((item) => item !== Wrapper));
              queueMicrotask(refreshFormValidity);
            },
          }}
        >
          {modalCode()}
        </ModalContextProvider>
      );
    }
    setModalStack((stack) => [...stack, Wrapper]);
  };

  const submit = () => {
    const result = validation();
    if (!formValid() || !result.ok) {
      setShowIssuesPopover(true);
      return;
    }
    props.onSubmit(cloneGameState(result.value));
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

  return (
    <div
      {...rest}
      data-theme={theme()}
      class={["gi-state-editor", props.class]}
    >
      <StateEditorContext
        value={{
          gameState: () => state,
          dispatch,
          catalog,
          selectedSection,
          setSelectedSection,
          openModal,
          theme,
          setTheme,
          locale,
          setLocale,
          t,
          canUndo,
          canRedo,
          undo,
          redo,
        }}
      >
        <form
          ref={formRef}
          class="gi-editor-frame flex flex-col"
          onInput={refreshFormValidity}
          onChange={refreshFormValidity}
        >
          {/* Unified Toolbar */}
          <header class="relative z-20 flex-none border-b border-[var(--gi-editor-separator)] bg-[var(--gi-editor-toolbar)] backdrop-blur-md px-4 py-2.5">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="flex items-center gap-3 min-w-0">
                <h1 class="text-[15px] font-semibold text-[var(--gi-editor-text)] whitespace-nowrap m-0">
                  {t("editorTitle")}
                </h1>
                <div class="flex items-center gap-1">
                  <Button
                    size="sm"
                    disabled={!canUndo()}
                    onClick={undo}
                    title={t("undoTooltip")}
                  >
                    <UndoIcon class="w-3.5 h-3.5" />
                    <span>{t("undo")}</span>
                  </Button>
                  <Button
                    size="sm"
                    disabled={!canRedo()}
                    onClick={redo}
                    title={t("redoTooltip")}
                  >
                    <RedoIcon class="w-3.5 h-3.5" />
                    <span>{t("redo")}</span>
                  </Button>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <Show when={!props.locale}>
                  <SegmentedControl
                    size="sm"
                    value={locale()}
                    options={localeOptions()}
                    onChange={setLocale}
                  />
                </Show>

                <SegmentedControl
                  size="sm"
                  value={theme()}
                  options={themeOptions()}
                  onChange={setTheme}
                />

                <Show when={issues().length > 0 || !formValid()}>
                  <div class="relative">
                    <button
                      type="button"
                      onClick={() => setShowIssuesPopover((prev) => !prev)}
                      class="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--gi-editor-danger)]/35 bg-[var(--gi-editor-danger-soft)] px-2.5 py-1 text-[12px] font-medium text-[var(--gi-editor-danger-text)] cursor-pointer hover:opacity-90 transition gi-tabular"
                    >
                      <span>
                        {issues().length > 0
                          ? t("validationIssuesCount", {
                              count: issues().length,
                            })
                          : t("validationFormIncomplete")}
                      </span>
                    </button>

                    <Show when={showIssuesPopover()}>
                      <div class="absolute right-0 mt-2 w-80 max-h-80 overflow-y-auto rounded-[12px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)] shadow-[var(--gi-editor-sheet-shadow)] p-2 space-y-1 z-30 gi-editor-scroll">
                        <div class="px-2 py-1 text-[11px] font-semibold text-[var(--gi-editor-text-secondary)]">
                          {t("validationPopoverTitle")}
                        </div>
                        <Show when={!formValid() && issues().length === 0}>
                          <div class="px-2 py-1.5 text-[12px] text-[var(--gi-editor-danger-text)]">
                            {t("validationFormInvalidHint")}
                          </div>
                        </Show>
                        <For each={issues()}>
                          {(issue) => (
                            <div class="flex items-center gap-1 rounded-[8px] hover:bg-[var(--gi-editor-danger-soft)] transition pr-1">
                              <button
                                type="button"
                                onClick={() => {
                                  if (issue.section) {
                                    setSelectedSection(issue.section);
                                  }
                                  setShowIssuesPopover(false);
                                }}
                                class="flex-1 min-w-0 text-left px-2.5 py-1.5 text-[12px] text-[var(--gi-editor-danger-text)] cursor-pointer"
                              >
                                {formatValidationIssue(issue, t)}
                              </button>
                              <Show when={issue.repair}>
                                {(repair) => (
                                  <button
                                    type="button"
                                    onClick={() => dispatch(repair())}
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

                <Button
                  variant="primary"
                  size="sm"
                  disabled={!formValid() || issues().length > 0}
                  onClick={submit}
                >
                  {t("done")}
                </Button>

                {props.children}
              </div>
            </div>
          </header>

          {/* Main Split View */}
          <div class="gi-editor-split">
            <main class="flex-1 min-w-0 bg-[var(--gi-editor-bg-canvas)] overflow-y-auto gi-editor-scroll">
              <BoardCanvas />
            </main>

            <aside class="gi-editor-inspector w-[430px] lg:w-[460px] xl:w-[500px] shrink-0 border-l border-[var(--gi-editor-separator)] bg-[var(--gi-editor-bg)] overflow-y-auto p-4 sm:p-5 box-border gi-editor-scroll @container">
              {renderInspector(
                selectedSection(),
                hasInitialValue,
                setSelectedSection,
              )}
            </aside>
          </div>
        </form>

        <For each={modalStack()}>{(modal) => modal()}</For>
      </StateEditorContext>
    </div>
  );
}

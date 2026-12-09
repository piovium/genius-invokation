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
  Match,
  Show,
  Switch,
  createEffect,
  createMemo,
  createSignal,
  omit,
  onSettled,
  untrack,
} from "solid-js";
import type { ComponentProps, JSX } from "@solidjs/web";
import type { GameState } from "@gi-tcg/core";
import { BoardCanvas } from "./board/BoardCanvas";
import { StateEditorContext } from "./context";
import {
  createReactiveTranslator,
  formatValidationIssue,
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
import {
  buildBaseEditorCatalog,
  getDefinitionName,
  prioritizeEditorCatalog,
} from "./state/catalog";
import type { DispatchEditorCommand, EditorCommand } from "./state/commands";
import { createDefaultGameState } from "./state/factory";
import { getPlayer } from "./state/lookup";
import {
  createEditorSession,
  dispatchSessionCommand,
  fixAllSessionIssues,
  redoSession,
  undoSession,
  type EditorSession,
} from "./state/session";
import type {
  EditorDragItem,
  EditorSection,
  EditorThemeMode,
  ValidatedGameState,
} from "./state/types";
import { validateState } from "./state/validator";
import { Button, SegmentedControl } from "./ui/Controls";
import { RedoIcon, UndoIcon } from "./ui/Icons";
import { ModalContextProvider } from "./ui/Modal";

export interface GameStateEditorProps
  extends Omit<ComponentProps<"div">, "onSubmit"> {
  /** Uncontrolled initial state snapshot seeded into the editor session on mount. */
  readonly initialValue?: GameState;
  /** Fixed UI locale; when omitted, renders a built-in language switcher. */
  readonly locale?: Locale;
  /** Invoked when the user submits a validated immutable game state. */
  readonly onSubmit: (state: ValidatedGameState) => void;
}

const THEME_STORAGE_KEY = "gi-tcg-state-editor-theme";
const LOCALE_STORAGE_KEY = "gi-tcg-state-editor-locale";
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

function readStoredOrDefaultLocale(): Locale {
  if (typeof window !== "undefined") {
    const stored = window.localStorage?.getItem(LOCALE_STORAGE_KEY);
    if (stored === "zh-CN" || stored === "en") {
      return stored;
    }
    const navLang = window.navigator?.language?.toLowerCase();
    if (navLang && !navLang.startsWith("zh")) {
      return "en";
    }
  }
  return "zh-CN";
}

function persistLocale(locale: Locale) {
  if (typeof window !== "undefined") {
    window.localStorage?.setItem(LOCALE_STORAGE_KEY, locale);
  }
}

function sectionOfKind<K extends EditorSection["kind"]>(
  section: EditorSection,
  kind: K,
): Extract<EditorSection, { kind: K }> | undefined {
  return section.kind === kind
    ? (section as Extract<EditorSection, { kind: K }>)
    : undefined;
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

function formatSectionLabel(
  section: EditorSection,
  state: GameState,
  locale: Locale,
  t: Translator,
): string {
  switch (section.kind) {
    case "global":
      return t("globalTitle");
    case "pile":
      return t("pileInspectorTitle", { who: section.who });
    case "hands":
      return t("handsInspectorTitle", { who: section.who });
    case "supports":
      return t("areaInspectorTitle", { who: section.who, area: t("supports") });
    case "summons":
      return t("areaInspectorTitle", { who: section.who, area: t("summons") });
    case "combatStatuses":
      return t("areaInspectorTitle", {
        who: section.who,
        area: t("combatStatuses"),
      });
    case "dice":
      return t("diceInspectorTitle", { who: section.who });
    case "playerInfo":
      return t("playerInfoTitle", { who: section.who });
    case "deckImport":
      return t("deckImportTitle", { who: section.who });
    case "character": {
      const character = getPlayer(state, section.who).characters[
        section.characterIndex
      ];
      if (!character) {
        return t("characterUnselectedTitle", {
          index: section.characterIndex + 1,
        });
      }
      return t("characterTitle", {
        index: section.characterIndex + 1,
        name: getDefinitionName(character.definition, locale),
      });
    }
  }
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

  const [session, setSession] = createSignal<EditorSession>(
    createEditorSession(initialState, MAX_HISTORY_SIZE),
  );
  const gameState = () => session().state;

  const [internalLocale, setInternalLocale] = createSignal<Locale>(
    readStoredOrDefaultLocale(),
  );
  const locale = createMemo(() => props.locale ?? internalLocale());
  const setLocale = (next: Locale) => {
    setInternalLocale(next);
    persistLocale(next);
  };
  const t = createReactiveTranslator(locale);

  const baseCatalog = createMemo(() =>
    buildBaseEditorCatalog(gameState().data, locale()),
  );
  const activeCharacterDefKey = createMemo(() =>
    gameState()
      .players.flatMap((player) =>
        player.characters.map((character) => character?.definition.id ?? -1),
      )
      .join(","),
  );
  const catalog = createMemo(() => {
    const ids = new Set(
      activeCharacterDefKey()
        .split(",")
        .map(Number)
        .filter((id) => id >= 0),
    );
    return prioritizeEditorCatalog(baseCatalog(), ids, locale());
  });
  const [selectedSection, setSelectedSection] = createSignal<EditorSection>({
    kind: "global",
  });
  const [mobilePane, setMobilePane] = createSignal<"board" | "inspector">(
    "board",
  );
  const [dragItem, setDragItem] = createSignal<EditorDragItem | null>(null);
  const [modalStack, setModalStack] = createSignal<(() => JSX.Element)[]>([]);
  const [theme, setThemeSignal] = createSignal<EditorThemeMode>(
    readStoredTheme(),
  );
  const [showIssuesPopover, setShowIssuesPopover] = createSignal(false);

  const validation = createMemo(() => validateState(gameState(), catalog()));
  const issues = createMemo(() => {
    const result = validation();
    return result.ok ? [] : result.errors;
  });
  const [formValid, setFormValid] = createSignal(true);
  let formRef!: HTMLFormElement;
  let inspectorRef!: HTMLElement;
  let validationAnchorRef!: HTMLDivElement;

  const selectSection = (section: EditorSection) => {
    setSelectedSection(section);
    setMobilePane("inspector");
    if (inspectorRef) {
      inspectorRef.scrollTop = 0;
    }
  };

  createEffect(
    () => issues().length === 0 && formValid(),
    (allClear) => {
      if (allClear) {
        setShowIssuesPopover(false);
      }
    },
  );

  createEffect(showIssuesPopover, (open) => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (
        validationAnchorRef &&
        event.target instanceof Node &&
        !validationAnchorRef.contains(event.target)
      ) {
        setShowIssuesPopover(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowIssuesPopover(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  });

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
    setSession((prev) =>
      dispatchSessionCommand(prev, command, performance.now()),
    );
    queueMicrotask(refreshFormValidity);
  };

  const repairableCommands = createMemo(() =>
    issues()
      .map((issue) => issue.repair)
      .filter((cmd): cmd is EditorCommand => typeof cmd !== "undefined"),
  );

  const fixAllIssues = () => {
    setSession((prev) => fixAllSessionIssues(prev, catalog(), performance.now()));
    queueMicrotask(refreshFormValidity);
  };

  const canUndo = () => session().canUndo;
  const canRedo = () => session().canRedo;

  const undo = () => {
    const next = undoSession(session());
    if (!next) {
      return;
    }
    setSession(next);
    queueMicrotask(refreshFormValidity);
  };

  const redo = () => {
    const next = redoSession(session());
    if (!next) {
      return;
    }
    setSession(next);
    queueMicrotask(refreshFormValidity);
  };

  onSettled(() => {
    const stack = new DisposableStack();
    const onKeyDown = (event: KeyboardEvent) => {
      if (modalStack().length > 0 || isEditableTarget(event.target)) {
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
    const onDragEnd = () => {
      setDragItem(null);
    };
    window.addEventListener("dragend", onDragEnd);
    stack.defer(() => window.removeEventListener("dragend", onDragEnd));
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
    props.onSubmit(result.value);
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

  const mobilePaneOptions = createMemo(() => [
    { value: "board" as const, label: t("paneBoard") },
    { value: "inspector" as const, label: t("paneInspector") },
  ]);

  const selectedSectionLabel = createMemo(() =>
    formatSectionLabel(selectedSection(), gameState(), locale(), t),
  );

  return (
    <div
      {...rest}
      data-theme={theme()}
      class={["gi-state-editor", props.class]}
    >
      <StateEditorContext
        value={{
          gameState,
          dispatch,
          catalog,
          selectedSection,
          setSelectedSection: selectSection,
          dragItem,
          setDragItem,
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
          <header class="gi-editor-toolbar relative z-20 flex-none border-b border-[var(--gi-editor-separator)] bg-[var(--gi-editor-toolbar)] backdrop-blur-md px-3 py-2 sm:px-4 sm:py-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
              <div class="flex items-center gap-2 sm:gap-3 min-w-0">
                <Show when={props.children}>
                  <div class="flex items-center gap-2 shrink-0">
                    {props.children}
                    <div
                      aria-hidden="true"
                      class="h-4 w-px bg-[var(--gi-editor-separator)]"
                    />
                  </div>
                </Show>

                <h1 class="gi-editor-title text-[15px] font-semibold text-[var(--gi-editor-text)] whitespace-nowrap m-0">
                  {t("editorTitle")}
                </h1>
                <div class="flex items-center gap-1">
                  <Button
                    size="sm"
                    disabled={!canUndo()}
                    onClick={undo}
                    aria-label={t("undo")}
                    title={t("undoTooltip")}
                  >
                    <UndoIcon class="w-3.5 h-3.5" />
                    <span class="gi-editor-btn-label">{t("undo")}</span>
                  </Button>
                  <Button
                    size="sm"
                    disabled={!canRedo()}
                    onClick={redo}
                    aria-label={t("redo")}
                    title={t("redoTooltip")}
                  >
                    <RedoIcon class="w-3.5 h-3.5" />
                    <span class="gi-editor-btn-label">{t("redo")}</span>
                  </Button>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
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

                <div
                  aria-hidden="true"
                  class="hidden sm:block h-4 w-px bg-[var(--gi-editor-separator)] mx-0.5"
                />

                <Show when={issues().length > 0 || !formValid()}>
                  <div
                    ref={validationAnchorRef}
                    class="gi-editor-validation-anchor"
                  >
                    <button
                      type="button"
                      aria-expanded={showIssuesPopover() ? "true" : "false"}
                      aria-haspopup="dialog"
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
                      <div class="gi-editor-validation-popover max-h-80 overflow-y-auto rounded-[12px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)] shadow-[var(--gi-editor-sheet-shadow)] p-2 space-y-1 z-30 gi-editor-scroll">
                        <div class="flex items-center justify-between gap-2 px-2 py-1">
                          <span class="text-[11px] font-semibold text-[var(--gi-editor-text-secondary)]">
                            {t("validationPopoverTitle")}
                          </span>
                          <Show when={repairableCommands().length >= 2}>
                            <button
                              type="button"
                              onClick={fixAllIssues}
                              class="shrink-0 px-2 py-0.5 rounded-[6px] border border-[var(--gi-editor-accent)]/35 bg-[var(--gi-editor-accent-soft)] text-[11px] font-medium text-[var(--gi-editor-accent-text)] hover:opacity-90 cursor-pointer transition"
                            >
                              {t("fixAll")}
                            </button>
                          </Show>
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
                                    selectSection(issue.section);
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
              </div>
            </div>
          </header>

          {/* Compact Pane Switcher (< 960px container) */}
          <div class="gi-editor-mobile-bar flex-none items-center justify-between gap-2 border-b border-[var(--gi-editor-separator)] bg-[var(--gi-editor-surface)] px-3 py-1.5">
            <SegmentedControl
              size="sm"
              value={mobilePane()}
              options={mobilePaneOptions()}
              onChange={setMobilePane}
            />
            <button
              type="button"
              onClick={() => setMobilePane("inspector")}
              class="min-w-0 truncate rounded-[7px] bg-[var(--gi-editor-zone-bg)] px-2.5 py-1 text-[12px] font-medium text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)] cursor-pointer transition"
            >
              {selectedSectionLabel()}
            </button>
          </div>

          {/* Main Split View */}
          <div class="gi-editor-split" data-mobile-pane={mobilePane()}>
            <main class="gi-editor-board bg-[var(--gi-editor-bg-canvas)] gi-editor-scroll">
              <BoardCanvas />
            </main>

            <aside
              ref={inspectorRef}
              class="gi-editor-inspector border-l border-[var(--gi-editor-separator)] bg-[var(--gi-editor-inspector-bg)] p-4 sm:p-5 box-border gi-editor-scroll @container"
            >
              <Switch>
                <Match when={sectionOfKind(selectedSection(), "global")}>
                  <GlobalInspector hasInitialValue={hasInitialValue} />
                </Match>
                <Match when={sectionOfKind(selectedSection(), "pile")}>
                  {(sec) => (
                    <CardCollectionInspector who={sec().who} area="pile" />
                  )}
                </Match>
                <Match when={sectionOfKind(selectedSection(), "hands")}>
                  {(sec) => (
                    <CardCollectionInspector who={sec().who} area="hands" />
                  )}
                </Match>
                <Match when={sectionOfKind(selectedSection(), "character")}>
                  {(sec) => (
                    <CharacterInspector
                      who={sec().who}
                      characterIndex={sec().characterIndex}
                      onSelectSection={selectSection}
                    />
                  )}
                </Match>
                <Match when={sectionOfKind(selectedSection(), "supports")}>
                  {(sec) => (
                    <EntityAreaInspector who={sec().who} area="supports" />
                  )}
                </Match>
                <Match when={sectionOfKind(selectedSection(), "summons")}>
                  {(sec) => (
                    <EntityAreaInspector who={sec().who} area="summons" />
                  )}
                </Match>
                <Match when={sectionOfKind(selectedSection(), "combatStatuses")}>
                  {(sec) => (
                    <EntityAreaInspector
                      who={sec().who}
                      area="combatStatuses"
                    />
                  )}
                </Match>
                <Match when={sectionOfKind(selectedSection(), "dice")}>
                  {(sec) => <DiceInspector who={sec().who} />}
                </Match>
                <Match when={sectionOfKind(selectedSection(), "playerInfo")}>
                  {(sec) => <PlayerInfoInspector who={sec().who} />}
                </Match>
                <Match when={sectionOfKind(selectedSection(), "deckImport")}>
                  {(sec) => <DeckImportInspector who={sec().who} />}
                </Match>
              </Switch>
            </aside>
          </div>
        </form>

        <For each={modalStack()}>{(modal) => modal()}</For>
      </StateEditorContext>
    </div>
  );
}

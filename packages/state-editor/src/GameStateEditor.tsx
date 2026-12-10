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
  formatSessionHistoryLabel,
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
import { CommandPaletteModal } from "./inspector/modals/CommandPaletteModal";
import { ShortcutsModal } from "./inspector/modals/ShortcutsModal";
import { SnapshotModal } from "./inspector/modals/SnapshotModal";
import {
  buildBaseEditorCatalog,
  getDefinitionName,
  prioritizeEditorCatalog,
} from "./state/catalog";
import type { DispatchEditorCommand, EditorCommand } from "./state/commands";
import { createDefaultGameState } from "./state/factory";
import { getPlayer } from "./state/lookup";
import {
  commitSessionCommands,
  createEditorSession,
  dispatchSessionCommand,
  fixAllSessionIssues,
  jumpSessionHistory,
  redoSession,
  replaceSessionState,
  undoSession,
  type EditorSession,
  type SessionHistoryLabel,
} from "./state/session";
import type {
  EditorDragItem,
  EditorSection,
  EditorThemeMode,
  ValidatedGameState,
} from "./state/types";
import { validateState } from "./state/validator";
import { Button, SegmentedControl } from "./ui/Controls";
import {
  CodeIcon,
  HistoryIcon,
  KeyboardIcon,
  RedoIcon,
  SearchIcon,
  UndoIcon,
} from "./ui/Icons";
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
const TOAST_DURATION_MS = 3500;

interface ToastState {
  readonly id: number;
  readonly message: string;
  readonly undoable: boolean;
}

interface TimelineEntry {
  readonly key: string;
  readonly offset: number;
  readonly label: SessionHistoryLabel;
  readonly kind: "future" | "present" | "past";
}

function bindPopoverDismiss(
  getAnchor: () => HTMLElement | undefined,
  onDismiss: () => void,
) {
  const onPointerDown = (event: PointerEvent) => {
    const anchor = getAnchor();
    if (
      anchor &&
      event.target instanceof Node &&
      !anchor.contains(event.target)
    ) {
      onDismiss();
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      onDismiss();
    }
  };
  window.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("keydown", onKeyDown);
  return () => {
    window.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("keydown", onKeyDown);
  };
}

function readStorage(key: string): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage?.setItem(key, value);
  } catch {
    // Ignore storage quota or iframe security restrictions.
  }
}

function readStoredTheme(): EditorThemeMode {
  const value = readStorage(THEME_STORAGE_KEY);
  if (value === "light" || value === "dark" || value === "system") {
    return value;
  }
  return "system";
}

function readStoredOrDefaultLocale(): Locale {
  const stored = readStorage(LOCALE_STORAGE_KEY);
  if (stored === "zh-CN" || stored === "en") {
    return stored;
  }
  if (typeof window !== "undefined") {
    const navLang = window.navigator?.language?.toLowerCase();
    if (navLang && !navLang.startsWith("zh")) {
      return "en";
    }
  }
  return "zh-CN";
}

function persistLocale(locale: Locale) {
  writeStorage(LOCALE_STORAGE_KEY, locale);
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
  const [showHistoryPopover, setShowHistoryPopover] = createSignal(false);
  const [toast, setToast] = createSignal<ToastState | null>(null);

  const validation = createMemo(() => validateState(gameState(), catalog()));
  const issues = createMemo(() => {
    const result = validation();
    return result.ok ? [] : result.errors;
  });
  const isDirty = createMemo(() => !Object.is(gameState(), initialState));
  const [formValid, setFormValid] = createSignal(true);
  let formRef!: HTMLFormElement;
  let inspectorRef!: HTMLElement;
  let validationAnchorRef!: HTMLDivElement;
  let historyAnchorRef!: HTMLDivElement;
  let toastSeq = 0;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  const notify = (
    message: string,
    options?: { readonly undoable?: boolean },
  ) => {
    toastSeq += 1;
    const id = toastSeq;
    if (typeof toastTimer !== "undefined") {
      clearTimeout(toastTimer);
    }
    setToast({ id, message, undoable: Boolean(options?.undoable) });
    toastTimer = setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, TOAST_DURATION_MS);
  };

  const selectSection = (section: EditorSection) => {
    setSelectedSection(section);
    setMobilePane("inspector");
    if (inspectorRef) {
      inspectorRef.scrollTop = 0;
    }
    queueMicrotask(refreshFormValidity);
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
    return bindPopoverDismiss(
      () => validationAnchorRef,
      () => setShowIssuesPopover(false),
    );
  });

  createEffect(showHistoryPopover, (open) => {
    if (!open) {
      return;
    }
    return bindPopoverDismiss(
      () => historyAnchorRef,
      () => setShowHistoryPopover(false),
    );
  });

  const setTheme = (next: EditorThemeMode) => {
    setThemeSignal(next);
    writeStorage(THEME_STORAGE_KEY, next);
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

  const dispatchBatch = (commands: readonly EditorCommand[]) => {
    setSession((prev) =>
      commitSessionCommands(prev, commands, null, performance.now()),
    );
    queueMicrotask(refreshFormValidity);
  };

  const repairableCommands = createMemo(() =>
    issues()
      .map((issue) => issue.repair)
      .filter((cmd): cmd is EditorCommand => typeof cmd !== "undefined"),
  );

  const fixAllIssues = () => {
    const prev = session();
    const next = fixAllSessionIssues(prev, catalog(), performance.now());
    if (next === prev) {
      return;
    }
    setSession(next);
    queueMicrotask(refreshFormValidity);
    notify(t("toast.fixedIssues"), { undoable: true });
  };

  const resetToInitial = () => {
    const prev = session();
    const next = replaceSessionState(
      prev,
      initialState,
      { kind: "reset" },
      performance.now(),
    );
    if (next === prev) {
      return;
    }
    setSession(next);
    setShowHistoryPopover(false);
    queueMicrotask(refreshFormValidity);
    notify(t("toast.resetInitial"), { undoable: true });
  };

  const loadSnapshotState = (nextState: GameState) => {
    const prev = session();
    const next = replaceSessionState(
      prev,
      nextState,
      { kind: "importSnapshot" },
      performance.now(),
    );
    if (next === prev) {
      return;
    }
    setSession(next);
    selectSection({ kind: "global" });
    setShowHistoryPopover(false);
    queueMicrotask(refreshFormValidity);
    notify(t("toast.importedSnapshot"), { undoable: true });
  };

  const canUndo = () => session().canUndo;
  const canRedo = () => session().canRedo;

  const undoTooltipText = createMemo(() => {
    if (!canUndo()) {
      return t("undoTooltip");
    }
    return t("undoActionTooltip", {
      action: formatSessionHistoryLabel(session().presentLabel, t),
    });
  });

  const redoTooltipText = createMemo(() => {
    const labels = session().futureLabels;
    const nextLabel = labels[labels.length - 1];
    if (!nextLabel) {
      return t("redoTooltip");
    }
    return t("redoActionTooltip", {
      action: formatSessionHistoryLabel(nextLabel, t),
    });
  });

  const timelineEntries = createMemo<readonly TimelineEntry[]>(() => {
    const cur = session();
    const future: TimelineEntry[] = cur.futureLabels.map((label, idx) => {
      const offset = cur.futureLabels.length - idx;
      return { key: `f-${offset}`, offset, label, kind: "future" };
    });
    const present: TimelineEntry = {
      key: "present",
      offset: 0,
      label: cur.presentLabel,
      kind: "present",
    };
    const past: TimelineEntry[] = cur.pastLabels
      .map((label, idx) => {
        const offset = -(cur.pastLabels.length - idx);
        return {
          key: `p-${offset}`,
          offset,
          label,
          kind: "past" as const,
        };
      })
      .toReversed();
    return [...future, present, ...past];
  });

  const undo = () => {
    const current = session();
    const next = undoSession(current);
    if (!next) {
      return;
    }
    setSession(next);
    queueMicrotask(refreshFormValidity);
    notify(
      t("toast.undone", {
        action: formatSessionHistoryLabel(current.presentLabel, t),
      }),
    );
  };

  const redo = () => {
    const next = redoSession(session());
    if (!next) {
      return;
    }
    setSession(next);
    queueMicrotask(refreshFormValidity);
    notify(
      t("toast.redone", {
        action: formatSessionHistoryLabel(next.presentLabel, t),
      }),
    );
  };

  const jumpToHistoryOffset = (offset: number) => {
    const next = jumpSessionHistory(session(), offset);
    if (!next) {
      return;
    }
    setSession(next);
    setShowHistoryPopover(false);
    queueMicrotask(refreshFormValidity);
  };

  const openModal = (modalCode: () => JSX.Element) => {
    setShowHistoryPopover(false);
    setShowIssuesPopover(false);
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

  const openSnapshotModal = (initialTab: "export" | "import" = "export") => {
    openModal(() => <SnapshotModal initialTab={initialTab} />);
  };

  const openShortcutsModal = () => {
    openModal(() => <ShortcutsModal />);
  };

  const openCommandPalette = () => {
    const undoLabel = canUndo()
      ? formatSessionHistoryLabel(session().presentLabel, t)
      : undefined;
    const futureLabels = session().futureLabels;
    const redoTarget = futureLabels[futureLabels.length - 1];
    const redoLabel = redoTarget
      ? formatSessionHistoryLabel(redoTarget, t)
      : undefined;
    openModal(() => (
      <CommandPaletteModal
        hasFixedLocale={Boolean(props.locale)}
        undoActionLabel={undoLabel}
        redoActionLabel={redoLabel}
        repairableIssueCount={repairableCommands().length}
        onFixAllIssues={fixAllIssues}
      />
    ));
  };

  const submit = () => {
    const currentFormValid = formRef ? formRef.checkValidity() : true;
    setFormValid(currentFormValid);
    const result = validation();
    if (!currentFormValid || !result.ok) {
      setShowHistoryPopover(false);
      setShowIssuesPopover(true);
      return;
    }
    props.onSubmit(result.value);
  };

  onSettled(() => {
    const stack = new DisposableStack();
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        modalStack().length > 0 ||
        event.isComposing ||
        event.keyCode === 229
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && !event.altKey) {
        if (key === "k") {
          event.preventDefault();
          openCommandPalette();
          return;
        }
        if (key === "s") {
          event.preventDefault();
          submit();
          return;
        }
        if (isEditableTarget(event.target)) {
          return;
        }
        if (key === "z" && !event.shiftKey) {
          event.preventDefault();
          undo();
        } else if ((key === "z" && event.shiftKey) || (key === "y" && !event.shiftKey)) {
          event.preventDefault();
          redo();
        }
        return;
      }
      if (isEditableTarget(event.target) || event.altKey) {
        return;
      }
      if (event.key === "?") {
        event.preventDefault();
        openShortcutsModal();
      } else if (key === "g" && !event.shiftKey) {
        event.preventDefault();
        selectSection({ kind: "global" });
      } else if (
        !event.shiftKey &&
        event.key >= "1" &&
        event.key <= "6"
      ) {
        event.preventDefault();
        const slotNum = Number(event.key) - 1;
        selectSection({
          kind: "character",
          who: slotNum < 3 ? 0 : 1,
          characterIndex: slotNum % 3,
        });
      }
    };
    registerKeydownDisposable(stack, onKeyDown);
    const onDragEnd = () => {
      setDragItem(null);
    };
    window.addEventListener("dragend", onDragEnd);
    stack.defer(() => window.removeEventListener("dragend", onDragEnd));
    stack.defer(() => {
      if (typeof toastTimer !== "undefined") {
        clearTimeout(toastTimer);
      }
    });
    return () => stack.dispose();
  });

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
          dispatchBatch,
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
          issues,
          isDirty,
          notify,
          resetToInitial,
          loadSnapshotState,
          openSnapshotModal,
          refreshFormValidity,
        }}
      >
        <form
          ref={formRef}
          class="gi-editor-frame flex flex-col"
          onSubmit={(event) => event.preventDefault()}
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

                <h1 class="gi-editor-title flex items-center gap-1.5 text-[15px] font-semibold text-[var(--gi-editor-text)] whitespace-nowrap m-0">
                  <span>{t("editorTitle")}</span>
                  <Show when={isDirty()}>
                    <span
                      title={t("history.unsavedDot")}
                      aria-label={t("history.unsavedDot")}
                      class="w-1.5 h-1.5 rounded-full bg-[var(--gi-editor-accent)] shrink-0"
                    />
                  </Show>
                </h1>
                <div class="flex items-center gap-1">
                  <Button
                    size="sm"
                    disabled={!canUndo()}
                    onClick={undo}
                    aria-label={t("undo")}
                    title={undoTooltipText()}
                  >
                    <UndoIcon class="w-3.5 h-3.5" />
                    <span class="gi-editor-btn-label">{t("undo")}</span>
                  </Button>
                  <Button
                    size="sm"
                    disabled={!canRedo()}
                    onClick={redo}
                    aria-label={t("redo")}
                    title={redoTooltipText()}
                  >
                    <RedoIcon class="w-3.5 h-3.5" />
                    <span class="gi-editor-btn-label">{t("redo")}</span>
                  </Button>

                  <div
                    ref={historyAnchorRef}
                    class="gi-editor-history-anchor"
                  >
                    <Button
                      size="sm"
                      aria-label={t("history.buttonTitle")}
                      title={t("history.buttonTitle")}
                      aria-expanded={showHistoryPopover() ? "true" : "false"}
                      aria-haspopup="dialog"
                      onClick={() => {
                        setShowIssuesPopover(false);
                        setShowHistoryPopover((prev) => !prev);
                      }}
                    >
                      <HistoryIcon class="w-3.5 h-3.5" />
                      <Show when={session().history.past.length > 0}>
                        <span class="gi-tabular text-[11px] text-[var(--gi-editor-text-secondary)]">
                          {session().history.past.length}
                        </span>
                      </Show>
                    </Button>

                    <Show when={showHistoryPopover()}>
                      <div class="gi-editor-history-popover max-h-[min(20rem,calc(100dvh-5rem))] overflow-y-auto rounded-[12px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)] shadow-[var(--gi-editor-sheet-shadow)] p-2 space-y-1 z-30 gi-editor-scroll">
                        <div class="px-2 py-1 space-y-0.5">
                          <div class="flex items-center justify-between gap-2">
                            <span class="text-[11px] font-semibold text-[var(--gi-editor-text-secondary)]">
                              {t("history.title")}
                            </span>
                            <span class="text-[10px] text-[var(--gi-editor-text-tertiary)] gi-tabular">
                              {t("history.stepsCount", {
                                past: session().history.past.length,
                                future: session().history.future.length,
                              })}
                            </span>
                          </div>
                          <div class="text-[10px] text-[var(--gi-editor-text-tertiary)]">
                            {t("history.jumpHint")}
                          </div>
                        </div>

                        <For each={timelineEntries()}>
                          {(entry) => (
                            <button
                              type="button"
                              disabled={entry.kind === "present"}
                              onClick={() => jumpToHistoryOffset(entry.offset)}
                              class={[
                                "w-full flex items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[12px] transition",
                                entry.kind === "present"
                                  ? "bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] font-semibold cursor-default"
                                  : entry.kind === "future"
                                    ? "text-[var(--gi-editor-text-tertiary)] hover:bg-[var(--gi-editor-zone-bg)] hover:text-[var(--gi-editor-text)] cursor-pointer"
                                    : "text-[var(--gi-editor-text)] hover:bg-[var(--gi-editor-zone-bg)] cursor-pointer",
                              ]}
                            >
                              <span class="truncate">
                                {formatSessionHistoryLabel(entry.label, t)}
                              </span>
                              <Show when={entry.kind === "present"}>
                                <span class="shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-[var(--gi-editor-accent)] text-white">
                                  {t("history.currentBadge")}
                                </span>
                              </Show>
                            </button>
                          )}
                        </For>
                      </div>
                    </Show>
                  </div>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <Button
                  size="sm"
                  onClick={openCommandPalette}
                  aria-label={t("cmd.buttonTooltip")}
                  title={t("cmd.buttonTooltip")}
                >
                  <SearchIcon class="w-3.5 h-3.5" />
                  <span class="gi-editor-btn-label">{t("cmd.button")}</span>
                  <kbd class="hidden sm:inline-flex gi-kbd">⌘K</kbd>
                </Button>

                <Button
                  size="sm"
                  onClick={() => openSnapshotModal("export")}
                  aria-label={t("snapshot.buttonTitle")}
                  title={t("snapshot.buttonTitle")}
                >
                  <CodeIcon class="w-3.5 h-3.5" />
                </Button>

                <Button
                  size="sm"
                  onClick={openShortcutsModal}
                  aria-label={t("shortcuts.buttonTitle")}
                  title={t("shortcuts.buttonTitle")}
                >
                  <KeyboardIcon class="w-3.5 h-3.5" />
                </Button>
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
                      onClick={() => {
                        setShowHistoryPopover(false);
                        setShowIssuesPopover((prev) => !prev);
                      }}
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
                      <div class="gi-editor-validation-popover max-h-[min(20rem,calc(100dvh-5rem))] overflow-y-auto rounded-[12px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)] shadow-[var(--gi-editor-sheet-shadow)] p-2 space-y-1 z-30 gi-editor-scroll">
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

        <Show when={toast()}>
          {(current) => (
            <div
              role="status"
              aria-live="polite"
              class="gi-editor-toast flex items-center gap-2.5 rounded-full border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)] shadow-[var(--gi-editor-sheet-shadow)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--gi-editor-text)]"
            >
              <span class="truncate">{current().message}</span>
              <Show when={current().undoable && canUndo()}>
                <button
                  type="button"
                  onClick={() => {
                    setToast(null);
                    undo();
                  }}
                  class="shrink-0 px-2 py-0.5 rounded-full bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] text-[11px] font-semibold hover:opacity-85 cursor-pointer transition"
                >
                  {t("toast.undoAction")}
                </button>
              </Show>
            </div>
          )}
        </Show>
      </StateEditorContext>
    </div>
  );
}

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
  createStore,
  omit,
  onSettled,
  reconcile,
  snapshot,
  untrack,
} from "solid-js";
import type { ComponentProps, JSX } from "@solidjs/web";
import { makePersisted } from "@solid-primitives/storage";
import { CURRENT_VERSION, type GameState } from "@gi-tcg/core";
import { BoardCanvas } from "./board/BoardCanvas";
import { StateEditorContext } from "./context";
import { createEditorTranslator, type Locale, type Translator } from "./i18n";
import { CardCollectionInspector } from "./inspector/CardCollectionInspector";
import { CharacterInspector } from "./inspector/CharacterInspector";
import { DeckImportInspector } from "./inspector/DeckImportInspector";
import { DiceInspector } from "./inspector/DiceInspector";
import { EntityAreaInspector } from "./inspector/EntityAreaInspector";
import { GlobalInspector } from "./inspector/GlobalInspector";
import { PlayerInfoInspector } from "./inspector/PlayerInfoInspector";
import { SnapshotModal } from "./inspector/modals/SnapshotModal";
import {
  buildBaseEditorCatalog,
  getDefinitionName,
  prioritizeEditorCatalog,
} from "./state/catalog";
import { cloneGameState, createDefaultGameState } from "./state/factory";
import { prepareNewRound, swapPlayers } from "./state/mutations";
import type { EditorDragItem, EditorSection, EditorThemeMode, MutableDraft, UpdateGameState } from "./state/types";
import { validateGameState } from "./state/validator";
import { Button, SegmentedControl } from "./ui/Controls";
import { CodeIcon, RedoIcon, SwapIcon, UndoIcon } from "./ui/Icons";
import { ModalContextProvider } from "./ui/Modal";

export interface GameStateEditorProps
  extends Omit<ComponentProps<"div">, "onSubmit"> {
  /** Uncontrolled initial state snapshot seeded into the editor session on mount. */
  readonly initialValue?: GameState;
  /** Fixed UI locale; when omitted, renders a built-in language switcher. */
  readonly locale?: Locale;
  /** Invoked when the user submits a validated game state. */
  readonly onSubmit: (state: GameState) => void;
  /** Invoked whenever the dirty status changes. */
  readonly onDirtyChange?: (dirty: boolean) => void;
  readonly children?: JSX.Element;
}

const THEME_STORAGE_KEY = "gi-tcg-state-editor-theme";
const LOCALE_STORAGE_KEY = "gi-tcg-state-editor-locale";
const MAX_HISTORY_SIZE = 50;
const TOAST_DURATION_MS = 3500;

function getDefaultLocale(): Locale {
  if (typeof navigator !== "undefined") {
    const lang = navigator.language.toLowerCase();
    if (lang && !lang.startsWith("zh")) {
      return "en";
    }
  }
  return "zh-CN";
}

function sectionOfKind<K extends EditorSection["kind"]>(
  section: EditorSection,
  kind: K,
): Extract<EditorSection, { kind: K }> | undefined {
  return section.kind === kind
    ? (section as Extract<EditorSection, { kind: K }>)
    : undefined;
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

function skillLogSignature(
  log: ReadonlyMap<number, readonly number[]>,
): string {
  return Array.from(log.entries(), ([key, skills]) =>
    `${key}:${skills.join(",")}`,
  ).join(";");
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
      const character = state.players[section.who].characters[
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
    "onDirtyChange",
    "children",
    "class",
  );
  const hasInitialValue = untrack(() => Boolean(props.initialValue));
  const initialState = cloneGameState(
    untrack(() => props.initialValue) ?? createDefaultGameState(),
  );

  const [state, setState] = createStore<GameState>(
    cloneGameState(initialState),
  );
  const gameState = () => state;

  const [undoStack, setUndoStack] = createSignal<readonly GameState[]>([]);
  const [redoStack, setRedoStack] = createSignal<readonly GameState[]>([]);
  const [cleanAtUndoDepth, setCleanAtUndoDepth] = createSignal<number | null>(
    0,
  );
  const [snapshotVersion, setSnapshotVersion] =
    createSignal<string>(CURRENT_VERSION);

  const defaultLocale = getDefaultLocale();
  const [internalLocale, setInternalLocale] = makePersisted(
    createSignal<Locale>(defaultLocale),
    {
      name: LOCALE_STORAGE_KEY,
      serialize: (value) => value,
      deserialize: (value) =>
        value === "zh-CN" || value === "en" ? value : defaultLocale,
    },
  );
  const locale = createMemo(() => props.locale ?? internalLocale());
  const t = createEditorTranslator(locale);

  const [theme, setTheme] = makePersisted(
    createSignal<EditorThemeMode>("system"),
    {
      name: THEME_STORAGE_KEY,
      serialize: (value) => value,
      deserialize: (value) =>
        value === "light" || value === "dark" || value === "system"
          ? value
          : "system",
    },
  );

  const baseCatalog = createMemo(() =>
    buildBaseEditorCatalog(state.data, locale()),
  );
  const activeCharacterDefKey = createMemo(() =>
    state.players
      .flatMap((player) =>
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
  const [showIssuesPopover, setShowIssuesPopover] = createSignal(false);
  const [toast, setToast] = createSignal<{
    readonly id: number;
    readonly message: string;
  } | null>(null);

  const issues = createMemo(() => validateGameState(state, catalog(), t));
  const canUndo = () => undoStack().length > 0;
  const canRedo = () => redoStack().length > 0;
  const isDirty = createMemo(
    () => undoStack().length !== cleanAtUndoDepth(),
  );
  const [formValid, setFormValid] = createSignal(true);

  let formRef!: HTMLFormElement;
  let inspectorRef!: HTMLElement;
  let validationAnchorRef!: HTMLDivElement;
  let toastSeq = 0;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  createEffect(isDirty, (dirty) => {
    props.onDirtyChange?.(dirty);
  });

  const refreshFormValidity = () => {
    if (formRef) {
      setFormValid(formRef.checkValidity());
    }
  };

  onSettled(() => queueMicrotask(refreshFormValidity));

  const notify = (message: string) => {
    toastSeq += 1;
    const id = toastSeq;
    if (typeof toastTimer !== "undefined") {
      clearTimeout(toastTimer);
    }
    setToast({ id, message });
    toastTimer = setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, TOAST_DURATION_MS);
  };

  const selectSection = (section: EditorSection) => {
    setShowIssuesPopover(false);
    setSelectedSection(section);
    setMobilePane("inspector");
    if (inspectorRef) {
      inspectorRef.scrollTop = 0;
    }
    queueMicrotask(refreshFormValidity);
  };

  const ensureValidSelection = (nextState: GameState) => {
    const current = selectedSection();
    if (
      current.kind === "character" &&
      !nextState.players[current.who].characters[current.characterIndex]
    ) {
      setSelectedSection({ kind: "global" });
    }
  };

  const applySnapshotToStore = (nextState: GameState) => {
    const cloned = cloneGameState(nextState);
    setState(reconcile(cloned));
    setState((draft) => {
      const mutable = draft as MutableDraft<GameState>;
      mutable.players[0].roundSkillLog = new Map(
        cloned.players[0].roundSkillLog,
      );
      mutable.players[1].roundSkillLog = new Map(
        cloned.players[1].roundSkillLog,
      );
    });
  };

  const pushUndoSnapshot = (entry: GameState) => {
    const prevDepth = undoStack().length;
    setCleanAtUndoDepth((depth) => {
      if (depth === null || prevDepth < depth) {
        return null;
      }
      if (prevDepth + 1 > MAX_HISTORY_SIZE) {
        return depth > 0 ? depth - 1 : null;
      }
      return depth;
    });
    setUndoStack((prev) => {
      const next = [...prev, entry];
      return next.length > MAX_HISTORY_SIZE
        ? next.slice(next.length - MAX_HISTORY_SIZE)
        : next;
    });
    setRedoStack([]);
  };

  const updateState: UpdateGameState = (updater) => {
    const before = cloneGameState(snapshot(state));
    let mutated = true;
    setState((draft) => {
      const mutable = draft as MutableDraft<GameState>;
      const prevLog0 = mutable.players[0].roundSkillLog;
      const prevLog1 = mutable.players[1].roundSkillLog;
      const sig0 = skillLogSignature(prevLog0);
      const sig1 = skillLogSignature(prevLog1);
      if (updater(mutable) === false) {
        mutated = false;
        return;
      }
      if (
        mutable.players[0].roundSkillLog === prevLog0 &&
        skillLogSignature(mutable.players[0].roundSkillLog) !== sig0
      ) {
        mutable.players[0].roundSkillLog = new Map(
          mutable.players[0].roundSkillLog,
        );
      }
      if (
        mutable.players[1].roundSkillLog === prevLog1 &&
        skillLogSignature(mutable.players[1].roundSkillLog) !== sig1
      ) {
        mutable.players[1].roundSkillLog = new Map(
          mutable.players[1].roundSkillLog,
        );
      }
    });
    if (!mutated) {
      return;
    }
    pushUndoSnapshot(before);
    queueMicrotask(refreshFormValidity);
  };

  const replaceState = (nextState: GameState, version?: string) => {
    pushUndoSnapshot(cloneGameState(snapshot(state)));
    if (version) {
      setSnapshotVersion(version);
    }
    applySnapshotToStore(nextState);
    ensureValidSelection(nextState);
    queueMicrotask(refreshFormValidity);
  };

  const undo = () => {
    const stack = undoStack();
    if (stack.length === 0) {
      return;
    }
    const previous = stack[stack.length - 1];
    setRedoStack((prev) => [
      ...prev.slice(-(MAX_HISTORY_SIZE - 1)),
      cloneGameState(snapshot(state)),
    ]);
    setUndoStack(stack.slice(0, -1));
    applySnapshotToStore(previous);
    ensureValidSelection(previous);
    queueMicrotask(refreshFormValidity);
  };

  const redo = () => {
    const stack = redoStack();
    if (stack.length === 0) {
      return;
    }
    const next = stack[stack.length - 1];
    setUndoStack((prev) => [
      ...prev.slice(-(MAX_HISTORY_SIZE - 1)),
      cloneGameState(snapshot(state)),
    ]);
    setRedoStack(stack.slice(0, -1));
    applySnapshotToStore(next);
    ensureValidSelection(next);
    queueMicrotask(refreshFormValidity);
  };

  const resetToInitial = () => {
    if (!isDirty()) {
      return;
    }
    replaceState(initialState, CURRENT_VERSION);
    setCleanAtUndoDepth(undoStack().length);
    notify(t("toast.resetInitial"));
  };

  const handleSwapPlayers = () => {
    updateState((draft) => swapPlayers(draft));
    const current = selectedSection();
    if ("who" in current) {
      selectSection({
        ...current,
        who: current.who === 0 ? 1 : 0,
      });
    }
    notify(t("toast.swappedPlayers"));
  };

  const handlePrepareNewRound = () => {
    updateState((draft) => prepareNewRound(draft));
    notify(t("toast.newRound"));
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

  const repairableRepairs = createMemo(() =>
    issues()
      .map((issue) => issue.repair)
      .filter(
        (repair): repair is (draft: MutableDraft<GameState>) => void =>
          typeof repair === "function",
      ),
  );

  const fixAllIssues = () => {
    const repairs = repairableRepairs();
    if (repairs.length === 0) {
      return;
    }
    updateState((draft) => {
      repairs.forEach((repair) => repair(draft));
    });
  };

  const openModal = (modalCode: () => JSX.Element) => {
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

  const submit = () => {
    const currentFormValid = formRef ? formRef.reportValidity() : true;
    setFormValid(currentFormValid);
    if (!currentFormValid || issues().length > 0) {
      setShowIssuesPopover(true);
      return;
    }
    props.onSubmit(cloneGameState(snapshot(state)));
  };

  onSettled(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        modalStack().length > 0 ||
        document.querySelector("dialog[open]") ||
        event.isComposing ||
        event.keyCode === 229
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && !event.altKey) {
        if (key === "s" && !event.shiftKey) {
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
        } else if (
          (key === "z" && event.shiftKey) ||
          (key === "y" && !event.shiftKey)
        ) {
          event.preventDefault();
          redo();
        }
        return;
      }
      if (isEditableTarget(event.target) || event.altKey) {
        return;
      }
      if (key === "g" && !event.shiftKey) {
        event.preventDefault();
        selectSection({ kind: "global" });
      } else if (!event.shiftKey && event.key >= "1" && event.key <= "6") {
        event.preventDefault();
        const slotNum = Number(event.key) - 1;
        selectSection({
          kind: "character",
          who: slotNum < 3 ? 0 : 1,
          characterIndex: slotNum % 3,
        });
      }
    };
    const onDragEnd = () => {
      setDragItem(null);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("dragend", onDragEnd);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("dragend", onDragEnd);
      if (typeof toastTimer !== "undefined") {
        clearTimeout(toastTimer);
      }
    };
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
    formatSectionLabel(selectedSection(), state, locale(), t),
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
          updateState,
          replaceState,
          snapshotVersion,
          catalog,
          selectedSection,
          selectSection,
          dragItem,
          setDragItem,
          openModal,
          locale,
          setLocale: setInternalLocale,
          t,
          undo,
          redo,
          canUndo,
          canRedo,
          isDirty,
          resetToInitial,
          notify,
        }}
      >
        <form
          ref={formRef}
          class="gi-editor-frame flex flex-col"
          onSubmit={(event) => event.preventDefault()}
          onInput={refreshFormValidity}
          onChange={refreshFormValidity}
          onFocusOut={() => queueMicrotask(refreshFormValidity)}
        >
          {/* Unified Toolbar */}
          <header class="gi-editor-toolbar relative z-20 flex-none border-b border-[var(--gi-editor-separator)] bg-[var(--gi-editor-toolbar)] backdrop-blur-md px-3 py-2 sm:px-4 sm:py-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
              <div class="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0">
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
                      aria-hidden="true"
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

                <div class="flex items-center gap-1">
                  <Button
                    size="sm"
                    onClick={handleSwapPlayers}
                    aria-label={t("swapPlayers")}
                    title={t("swapPlayers")}
                  >
                    <SwapIcon class="w-3.5 h-3.5" />
                    <span class="gi-editor-btn-label">{t("swapPlayers")}</span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={handlePrepareNewRound}
                    title={t("prepareNewRound")}
                  >
                    <span>{t("prepareNewRound")}</span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => openModal(() => <SnapshotModal />)}
                    aria-label={t("snapshot.buttonTitle")}
                    title={t("snapshot.buttonTitle")}
                  >
                    <CodeIcon class="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <Show when={!props.locale}>
                  <SegmentedControl
                    size="sm"
                    value={locale()}
                    options={localeOptions()}
                    onChange={setInternalLocale}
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
                      <div class="gi-editor-validation-popover max-h-[min(20rem,calc(100dvh-5rem))] overflow-y-auto rounded-[12px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)] shadow-[var(--gi-editor-sheet-shadow)] p-2 space-y-1 z-30 gi-editor-scroll">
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

                <Button
                  size="sm"
                  variant="danger"
                  disabled={!isDirty()}
                  onClick={resetToInitial}
                >
                  {t("resetToInitial")}
                </Button>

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
              <BoardCanvas issues={issues()} />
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
            </div>
          )}
        </Show>
      </StateEditorContext>
    </div>
  );
}

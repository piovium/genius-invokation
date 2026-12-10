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
import { EditorToolbar } from "./EditorToolbar";
import { BoardCanvas } from "./board/BoardCanvas";
import { StateEditorContext } from "./context";
import { createEditorTranslator, type Locale } from "./i18n";
import { CardCollectionInspector } from "./inspector/CardCollectionInspector";
import { CharacterInspector } from "./inspector/CharacterInspector";
import { DeckImportInspector } from "./inspector/DeckImportInspector";
import { DiceInspector } from "./inspector/DiceInspector";
import { EntityAreaInspector } from "./inspector/EntityAreaInspector";
import { GlobalInspector } from "./inspector/GlobalInspector";
import { PlayerInfoInspector } from "./inspector/PlayerInfoInspector";
import { buildBaseEditorCatalog, prioritizeEditorCatalog } from "./state/catalog";
import { cloneGameState, createDefaultGameState } from "./state/factory";
import { prepareNewRound, swapPlayers } from "./state/mutations";
import { formatSectionLabel, sectionKey } from "./state/section";
import { encodeStateUrlToken } from "./state/url";
import type {
  EditorDragItem,
  EditorSection,
  EditorThemeMode,
  MutableDraft,
  UpdateGameState,
} from "./state/types";
import { validateGameState } from "./state/validator";
import { SegmentedControl } from "./ui/Controls";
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
  /** Optional builder that turns an encoded state token into a shareable URL. */
  readonly shareUrlBuilder?: (token: string) => string;
  readonly children?: JSX.Element;
}

const THEME_STORAGE_KEY = "gi-tcg-state-editor-theme";
const LOCALE_STORAGE_KEY = "gi-tcg-state-editor-locale";
const MAX_HISTORY_SIZE = 50;
const TOAST_DURATION_MS = 3500;
const MIN_INSPECTOR_WIDTH = 320;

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

export function GameStateEditor(props: GameStateEditorProps) {
  const rest = omit(
    props,
    "initialValue",
    "locale",
    "onSubmit",
    "onDirtyChange",
    "shareUrlBuilder",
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
  const [inspectorWidth, setInspectorWidth] = createSignal<number | null>(null);
  const [isResizing, setIsResizing] = createSignal(false);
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
  let splitRef!: HTMLDivElement;
  let inspectorRef!: HTMLElement;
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

  const copyShareLink = async () => {
    const builder = props.shareUrlBuilder;
    if (!builder) {
      return;
    }
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      notify(t("toast.clipboardFailed"));
      return;
    }
    let urlLength = 0;
    let buildFailed = false;
    const resolveUrl = async () => {
      try {
        const token = await encodeStateUrlToken(
          cloneGameState(snapshot(state)),
          snapshotVersion(),
        );
        const url = builder(token);
        urlLength = url.length;
        return url;
      } catch (error) {
        buildFailed = true;
        throw error;
      }
    };
    try {
      if (
        typeof ClipboardItem !== "undefined" &&
        typeof navigator.clipboard.write === "function"
      ) {
        const item = new ClipboardItem({
          "text/plain": resolveUrl().then(
            (url) => new Blob([url], { type: "text/plain" }),
          ),
        });
        await navigator.clipboard.write([item]);
      } else {
        await navigator.clipboard.writeText(await resolveUrl());
      }
      notify(t("toast.copiedShareLink", { length: urlLength }));
    } catch {
      notify(t(buildFailed ? "toast.shareLinkFailed" : "toast.clipboardFailed"));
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

  const handleResizerPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || !splitRef || !inspectorRef) {
      return;
    }
    event.preventDefault();
    const target = event.currentTarget as HTMLElement;
    target.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = inspectorRef.getBoundingClientRect().width;
    const maxWidth = Math.max(
      MIN_INSPECTOR_WIDTH,
      Math.round(splitRef.getBoundingClientRect().width * 0.52),
    );
    setIsResizing(true);

    const onPointerMove = (moveEvent: PointerEvent) => {
      const nextWidth = Math.min(
        maxWidth,
        Math.max(MIN_INSPECTOR_WIDTH, Math.round(startWidth + (startX - moveEvent.clientX))),
      );
      setInspectorWidth(nextWidth);
    };

    const stopResize = () => {
      setIsResizing(false);
      target.removeEventListener("pointermove", onPointerMove);
      target.removeEventListener("pointerup", stopResize);
      target.removeEventListener("pointercancel", stopResize);
    };

    target.addEventListener("pointermove", onPointerMove);
    target.addEventListener("pointerup", stopResize);
    target.addEventListener("pointercancel", stopResize);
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
      data-dragging={dragItem() ? "true" : "false"}
      data-drag-kind={dragItem()?.kind ?? ""}
      data-resizing={isResizing() ? "true" : "false"}
      style={
        inspectorWidth() !== null
          ? { "--gi-inspector-custom-w": `${inspectorWidth()}px` }
          : undefined
      }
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
          copyShareLink: props.shareUrlBuilder ? copyShareLink : undefined,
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
          <EditorToolbar
            fixedLocale={props.locale}
            theme={theme}
            setTheme={setTheme}
            issues={issues}
            formValid={formValid}
            showIssuesPopover={showIssuesPopover}
            setShowIssuesPopover={setShowIssuesPopover}
            onSwapPlayers={handleSwapPlayers}
            onPrepareNewRound={handlePrepareNewRound}
            onSubmit={submit}
          >
            {props.children}
          </EditorToolbar>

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
          <div
            ref={splitRef}
            class="gi-editor-split"
            data-mobile-pane={mobilePane()}
          >
            <main class="gi-editor-board bg-[var(--gi-editor-bg-canvas)]">
              <BoardCanvas issues={issues()} />
            </main>

            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={t("board.resizerAria")}
              tabindex={0}
              onPointerDown={handleResizerPointerDown}
              onDblClick={() => setInspectorWidth(null)}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                  event.preventDefault();
                  const current =
                    inspectorWidth() ??
                    (inspectorRef
                      ? Math.round(inspectorRef.getBoundingClientRect().width)
                      : 400);
                  const delta = event.key === "ArrowLeft" ? 24 : -24;
                  const maxWidth = splitRef
                    ? Math.max(
                        MIN_INSPECTOR_WIDTH,
                        Math.round(splitRef.getBoundingClientRect().width * 0.52),
                      )
                    : 840;
                  setInspectorWidth(
                    Math.min(
                      maxWidth,
                      Math.max(MIN_INSPECTOR_WIDTH, current + delta),
                    ),
                  );
                }
              }}
              class="gi-editor-resizer"
            />

            <aside
              ref={inspectorRef}
              class="gi-editor-inspector bg-[var(--gi-editor-inspector-bg)] box-border gi-editor-scroll @container"
            >
              <For each={[sectionKey(selectedSection())]}>
                {() => (
                  <div class="gi-inspector-enter">
                    <Switch>
                      <Match when={sectionOfKind(selectedSection(), "global")}>
                        <GlobalInspector hasInitialValue={hasInitialValue} />
                      </Match>
                      <Match when={sectionOfKind(selectedSection(), "pile")}>
                        {(sec) => (
                          <CardCollectionInspector
                            who={sec().who}
                            area="pile"
                          />
                        )}
                      </Match>
                      <Match when={sectionOfKind(selectedSection(), "hands")}>
                        {(sec) => (
                          <CardCollectionInspector
                            who={sec().who}
                            area="hands"
                          />
                        )}
                      </Match>
                      <Match
                        when={sectionOfKind(selectedSection(), "character")}
                      >
                        {(sec) => (
                          <CharacterInspector
                            who={sec().who}
                            characterIndex={sec().characterIndex}
                            onSelectSection={selectSection}
                          />
                        )}
                      </Match>
                      <Match
                        when={sectionOfKind(selectedSection(), "supports")}
                      >
                        {(sec) => (
                          <EntityAreaInspector
                            who={sec().who}
                            area="supports"
                          />
                        )}
                      </Match>
                      <Match when={sectionOfKind(selectedSection(), "summons")}>
                        {(sec) => (
                          <EntityAreaInspector
                            who={sec().who}
                            area="summons"
                          />
                        )}
                      </Match>
                      <Match
                        when={sectionOfKind(
                          selectedSection(),
                          "combatStatuses",
                        )}
                      >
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
                      <Match
                        when={sectionOfKind(selectedSection(), "playerInfo")}
                      >
                        {(sec) => <PlayerInfoInspector who={sec().who} />}
                      </Match>
                      <Match
                        when={sectionOfKind(selectedSection(), "deckImport")}
                      >
                        {(sec) => <DeckImportInspector who={sec().who} />}
                      </Match>
                    </Switch>
                  </div>
                )}
              </For>
            </aside>
          </div>
        </form>

        <For each={modalStack()}>{(modal) => modal()}</For>

        <Show when={toast()}>
          {(current) => (
            <div
              role="status"
              aria-live="polite"
              onClick={() => setToast(null)}
              class="gi-editor-toast flex items-center gap-2 rounded-full border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)]/92 backdrop-blur-xl shadow-[var(--gi-editor-sheet-shadow)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--gi-editor-text)] cursor-pointer"
            >
              <span
                aria-hidden="true"
                class="w-1.5 h-1.5 rounded-full bg-[var(--gi-editor-accent)] shrink-0"
              />
              <span class="truncate">{current().message}</span>
            </div>
          )}
        </Show>
      </StateEditorContext>
    </div>
  );
}

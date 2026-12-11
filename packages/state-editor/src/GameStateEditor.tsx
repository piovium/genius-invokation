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
import { makePersisted } from "@solid-primitives/storage";
import { CURRENT_VERSION, type GameState } from "@gi-tcg/core";
import { EditorToolbar } from "./EditorToolbar";
import { BoardCanvas } from "./board/BoardCanvas";
import {
  StateEditorContext,
  type SelectSectionOptions,
} from "./context";
import { createEditorHistory } from "./hooks/createEditorHistory";
import { attachEditorShortcuts } from "./hooks/createEditorShortcuts";
import { createInspectorResizer } from "./hooks/createInspectorResizer";
import { createEditorTranslator, type Locale } from "./i18n";
import { CardCollectionInspector } from "./inspector/CardCollectionInspector";
import { CharacterInspector } from "./inspector/CharacterInspector";
import { DeckImportInspector } from "./inspector/DeckImportInspector";
import { DiceInspector } from "./inspector/DiceInspector";
import { EntityAreaInspector } from "./inspector/EntityAreaInspector";
import { GlobalInspector } from "./inspector/GlobalInspector";
import { PlayerInfoInspector } from "./inspector/PlayerInfoInspector";
import { ShortcutsModal } from "./inspector/modals/ShortcutsModal";
import { buildBaseEditorCatalog, prioritizeEditorCatalog } from "./state/catalog";
import { cloneGameState, createDefaultGameState } from "./state/factory";
import { prepareNewRound, swapPlayers } from "./state/mutations";
import { formatSectionLabel, sectionKey } from "./state/section";
import { encodeStateUrlWithMeta } from "./state/url";
import type {
  EditorDragItem,
  EditorSection,
  EditorThemeMode,
  PlayerIndex,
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
const TOAST_DURATION_MS = 3500;
const LONG_SHARE_URL_THRESHOLD = 8000;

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
  // Uncontrolled session seed: read initialValue once on mount so external hosts remount via key.
  const hasInitialValue = untrack(() => Boolean(props.initialValue));
  const initialState = cloneGameState(
    untrack(() => props.initialValue) ?? createDefaultGameState(),
  );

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
  const [formValid, setFormValid] = createSignal(true);

  let formRef!: HTMLFormElement;
  let splitRef!: HTMLDivElement;
  let inspectorRef!: HTMLElement;
  let toastSeq = 0;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  const refreshFormValidity = () => {
    if (formRef) {
      setFormValid(formRef.checkValidity());
    }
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

  const history = createEditorHistory({
    initialState,
    initialVersion: CURRENT_VERSION,
    onSnapshotApplied: (nextState) => {
      ensureValidSelection(nextState);
      queueMicrotask(refreshFormValidity);
    },
  });

  const gameState = () => history.state;

  const updateState: UpdateGameState = (updater, options) => {
    history.updateState(updater, options);
    queueMicrotask(refreshFormValidity);
  };

  const replaceState = (nextState: GameState, version?: string) => {
    history.replaceState(nextState, version);
  };

  const undo = () => {
    history.undo();
  };

  const redo = () => {
    history.redo();
  };

  const baseCatalog = createMemo(() =>
    buildBaseEditorCatalog(history.state.data, locale()),
  );
  const activeCharacterDefKey = createMemo(() =>
    history.state.players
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

  const issues = createMemo(() =>
    validateGameState(history.state, catalog(), t, locale()),
  );

  createEffect(history.isDirty, (dirty) => {
    props.onDirtyChange?.(dirty);
  });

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

  const selectSection = (
    section: EditorSection,
    options?: SelectSectionOptions,
  ) => {
    setShowIssuesPopover(false);
    setSelectedSection(section);
    if (options?.openInspector !== false) {
      setMobilePane("inspector");
    }
    if (inspectorRef) {
      inspectorRef.scrollTop = 0;
    }
    queueMicrotask(refreshFormValidity);
  };

  const resetToInitial = () => {
    if (history.resetToInitial()) {
      notify(t("toast.resetInitial"));
    }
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
    let usedV0 = false;
    let buildFailed = false;
    const resolveUrl = async () => {
      try {
        const result = await encodeStateUrlWithMeta(
          history.snapshotState(),
          history.snapshotVersion(),
        );
        const url = builder(result.token);
        urlLength = url.length;
        usedV0 = result.format === "v0";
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
      if (urlLength > LONG_SHARE_URL_THRESHOLD) {
        notify(t("toast.copiedShareLinkLong", { length: urlLength }));
      } else if (usedV0) {
        notify(t("toast.copiedShareLinkV0", { length: urlLength }));
      } else {
        notify(t("toast.copiedShareLink", { length: urlLength }));
      }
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
    props.onSubmit(history.snapshotState());
  };

  const resizer = createInspectorResizer({
    getSplitEl: () => splitRef,
    getInspectorEl: () => inspectorRef,
  });

  attachEditorShortcuts({
    hasOpenModals: () => modalStack().length > 0,
    getContextPlayer: (): PlayerIndex => {
      const current = selectedSection();
      return "who" in current ? current.who : history.state.currentTurn;
    },
    onSubmit: submit,
    onUndo: undo,
    onRedo: redo,
    onSelectSection: selectSection,
    onOpenShortcutsHelp: () => openModal(() => <ShortcutsModal />),
  });

  onSettled(() => {
    const onDragEnd = () => {
      setDragItem(null);
    };
    window.addEventListener("dragend", onDragEnd);
    return () => {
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
    formatSectionLabel(selectedSection(), history.state, locale(), t),
  );

  return (
    <div
      {...rest}
      data-theme={theme()}
      data-dragging={dragItem() ? "true" : "false"}
      data-drag-kind={dragItem()?.kind ?? ""}
      data-resizing={resizer.isResizing() ? "true" : "false"}
      style={
        resizer.inspectorWidth() !== null
          ? { "--gi-inspector-custom-w": `${resizer.inspectorWidth()}px` }
          : undefined
      }
      class={["gi-state-editor", props.class]}
    >
      <StateEditorContext
        value={{
          gameState,
          updateState,
          replaceState,
          snapshotVersion: history.snapshotVersion,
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
          canUndo: history.canUndo,
          canRedo: history.canRedo,
          isDirty: history.isDirty,
          resetToInitial,
          notify,
          shareUrlBuilder: props.shareUrlBuilder,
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
              onPointerDown={resizer.handlePointerDown}
              onDblClick={resizer.resetWidth}
              onKeyDown={resizer.handleKeyDown}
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

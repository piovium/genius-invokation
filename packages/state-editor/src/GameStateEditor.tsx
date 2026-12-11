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
  createUniqueId,
  omit,
  onSettled,
  untrack,
} from "solid-js";
import type { ComponentProps, JSX } from "@solidjs/web";
import { makePersisted } from "@solid-primitives/storage";
import { CURRENT_VERSION, type GameState } from "@gi-tcg/core";
import { BoardCanvas } from "./board/BoardCanvas";
import { StateEditorContext, type SelectSectionOptions } from "./context";
import { createEditorHistory } from "./hooks/createEditorHistory";
import { createEditorTranslator, type Locale } from "./i18n";
import { CharacterInspector } from "./inspector/CharacterInspector";
import { DeckImportInspector } from "./inspector/DeckImportInspector";
import { DiceInspector } from "./inspector/DiceInspector";
import { EntityListPanel } from "./inspector/EntityListPanel";
import { GlobalInspector } from "./inspector/GlobalInspector";
import { PlayerInfoInspector } from "./inspector/PlayerInfoInspector";
import { SnapshotModal } from "./inspector/SnapshotModal";
import { buildBaseEditorCatalog, prioritizeEditorCatalog } from "./state/catalog";
import { cloneGameState, createDefaultGameState } from "./state/factory";
import {
  formatSectionLabel,
  prepareNewRound,
  sectionKey,
  swapPlayers,
} from "./state/ops";
import { encodeStateUrlToken } from "./state/serialization";
import type {
  EditorDragItem,
  EditorSection,
  EditorThemeMode,
  UpdateGameState,
} from "./state/types";
import { normalizeGameState, validateGameState } from "./state/validate";
import { Button, DropdownMenu, SegmentedControl } from "./ui/Controls";
import { ModalHost, type ModalEntry } from "./ui/Dialog";
import {
  CloseIcon,
  CodeIcon,
  LinkIcon,
  NextRoundIcon,
  RedoIcon,
  SwapIcon,
  UndoIcon,
} from "./ui/Icons";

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
  const hasInitialValue = untrack(() => Boolean(props.initialValue));
  const initialState = cloneGameState(
    untrack(() => props.initialValue) ?? createDefaultGameState(),
  );

  const defaultLocale = getDefaultLocale();
  const [internalLocale, setInternalLocale] = makePersisted(
    createSignal<Locale>(defaultLocale),
    {
      name: LOCALE_STORAGE_KEY,
      serialize: (v) => v,
      deserialize: (v) => (v === "zh-CN" || v === "en" ? v : defaultLocale),
    },
  );
  const locale = createMemo(() => props.locale ?? internalLocale());
  const t = createEditorTranslator(locale);

  const [theme, setTheme] = makePersisted(
    createSignal<EditorThemeMode>("system"),
    {
      name: THEME_STORAGE_KEY,
      serialize: (v) => v,
      deserialize: (v) =>
        v === "light" || v === "dark" || v === "system" ? v : "system",
    },
  );

  const [selectedSection, setSelectedSection] = createSignal<EditorSection>({
    kind: "global",
  });
  const [mobilePane, setMobilePane] = createSignal<"board" | "inspector">(
    "board",
  );
  const [modals, setModals] = createSignal<ModalEntry[]>([]);
  const [showIssuesPopover, setShowIssuesPopover] = createSignal(false);
  const [toast, setToast] = createSignal<{
    readonly id: number;
    readonly message: string;
    readonly undoable?: boolean;
  } | null>(null);
  const [formValid, setFormValid] = createSignal(true);
  const [dragItem, setDragItem] = createSignal<EditorDragItem | null>(null);

  let formRef!: HTMLFormElement;
  let inspectorRef!: HTMLElement;
  let validationAnchorRef: HTMLDivElement | undefined;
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

  const baseCatalog = createMemo(() =>
    buildBaseEditorCatalog(history.state.data, locale()),
  );
  const activeCharacterDefKey = createMemo(() =>
    history.state.players
      .flatMap((p) => p.characters.map((c) => c?.definition.id ?? -1))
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
  createEffect(
    () => issues().length === 0 && formValid(),
    (clear) => {
      if (clear) {
        setShowIssuesPopover(false);
      }
    },
  );
  onSettled(() => queueMicrotask(refreshFormValidity));

  const notify = (
    message: string,
    options?: { readonly undoable?: boolean },
  ) => {
    toastSeq += 1;
    const id = toastSeq;
    if (typeof toastTimer !== "undefined") {
      clearTimeout(toastTimer);
    }
    setToast({ id, message, undoable: options?.undoable });
    toastTimer = setTimeout(
      () => {
        setToast((prev) => (prev?.id === id ? null : prev));
      },
      options?.undoable ? 4200 : TOAST_DURATION_MS,
    );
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

  const openModal = (component: () => JSX.Element) => {
    setShowIssuesPopover(false);
    const id = createUniqueId();
    setModals((prev) => [...prev, { id, component }]);
  };

  const closeModal = (id: string) => {
    setModals((prev) => prev.filter((m) => m.id !== id));
    queueMicrotask(refreshFormValidity);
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
    try {
      const token = await encodeStateUrlToken(
        history.snapshotState(),
        history.snapshotVersion(),
      );
      const url = builder(token);
      await navigator.clipboard.writeText(url);
      notify(t("toast.copiedShareLink", { length: url.length }));
    } catch {
      notify(t("toast.clipboardFailed"));
    }
  };

  const submit = () => {
    const valid = formRef ? formRef.reportValidity() : true;
    setFormValid(valid);
    if (!valid || issues().length > 0) {
      setShowIssuesPopover(true);
      return;
    }
    props.onSubmit(history.snapshotState());
  };

  onSettled(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (modals().length > 0) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        const el = e.target as HTMLElement | null;
        if (el?.tagName === "INPUT" || el?.tagName === "TEXTAREA") {
          return;
        }
        e.preventDefault();
        if (e.shiftKey) {
          history.redo();
        } else {
          history.undo();
        }
      } else if (mod && e.key === "Enter") {
        e.preventDefault();
        submit();
      } else if (e.key === "Escape" && showIssuesPopover()) {
        e.preventDefault();
        setShowIssuesPopover(false);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (
        showIssuesPopover() &&
        validationAnchorRef &&
        !validationAnchorRef.contains(e.target as Node)
      ) {
        setShowIssuesPopover(false);
      }
    };
    const onDragEnd = () => {
      setDragItem(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("dragend", onDragEnd);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("dragend", onDragEnd);
      if (typeof toastTimer !== "undefined") {
        clearTimeout(toastTimer);
      }
    };
  });

  const hasFixableIssues = () => issues().some((issue) => issue.fixable);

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
          replaceState: history.replaceState,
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
          undo: history.undo,
          redo: history.redo,
          canUndo: history.canUndo,
          canRedo: history.canRedo,
          isDirty: history.isDirty,
          resetToInitial: () => {
            if (history.resetToInitial()) {
              notify(t("toast.resetInitial"));
            }
          },
          notify,
          shareUrlBuilder: props.shareUrlBuilder,
          copyShareLink: props.shareUrlBuilder ? copyShareLink : undefined,
        }}
      >
        <form
          ref={formRef}
          class="gi-editor-frame flex flex-col"
          onSubmit={(e) => e.preventDefault()}
          onInput={refreshFormValidity}
          onChange={refreshFormValidity}
        >
          <header class="gi-editor-toolbar relative z-20 flex-none min-h-[44px] border-b border-[var(--gi-editor-separator)] bg-[var(--gi-editor-toolbar)] backdrop-blur-xl px-3 py-1.5 sm:px-4 flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <Show when={props.children}>
                <div class="flex items-center gap-1.5 shrink-0">
                  {props.children}
                  <div class="h-4 w-px bg-[var(--gi-editor-separator)]" />
                </div>
              </Show>
              <h1 class="flex items-center gap-1.5 text-[14px] sm:text-[15px] font-semibold min-w-0">
                <span class="truncate">{t("editorTitle")}</span>
                <Show when={history.isDirty()}>
                  <span
                    title={t("unsavedChanges")}
                    aria-label={t("unsavedChanges")}
                    class="w-1.5 h-1.5 rounded-full bg-[var(--gi-editor-accent)] shrink-0"
                  />
                </Show>
              </h1>
              <div class="h-4 w-px bg-[var(--gi-editor-separator)]" />
              <Button
                size="sm"
                variant="subtle"
                disabled={!history.canUndo()}
                onClick={history.undo}
                aria-label={t("undo")}
                title={t("undoTooltip")}
                class="!px-1.5"
              >
                <UndoIcon />
              </Button>
              <Button
                size="sm"
                variant="subtle"
                disabled={!history.canRedo()}
                onClick={history.redo}
                aria-label={t("redo")}
                title={t("redoTooltip")}
                class="!px-1.5"
              >
                <RedoIcon />
              </Button>
            </div>

            <div class="flex items-center gap-1.5 shrink-0">
              <Show when={issues().length > 0 || !formValid()}>
                <div ref={validationAnchorRef} class="gi-editor-validation-anchor">
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={showIssuesPopover() ? "true" : "false"}
                    onClick={() => setShowIssuesPopover((v) => !v)}
                    class="gi-editor-control h-7 inline-flex items-center rounded-[7px] border border-[var(--gi-editor-danger)]/35 bg-[var(--gi-editor-danger-soft)] px-2.5 text-[12px] font-medium text-[var(--gi-editor-danger-text)] hover:bg-[var(--gi-editor-danger-ring)] transition cursor-pointer gi-tabular whitespace-nowrap"
                  >
                    {issues().length > 0
                      ? t("validationIssuesCount", { count: issues().length })
                      : t("validationFormIncomplete")}
                  </button>
                  <Show when={showIssuesPopover()}>
                    <div
                      role="dialog"
                      aria-label={t("validationPopoverTitle")}
                      class="gi-editor-validation-popover gi-popover-enter max-h-[min(20rem,calc(100dvh-5rem))] overflow-y-auto rounded-[12px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)]/95 backdrop-blur-xl shadow-[var(--gi-editor-sheet-shadow)] p-2 space-y-1 z-30 gi-editor-scroll"
                    >
                      <div class="flex items-center justify-between gap-2 px-2 py-1">
                        <span class="text-[11px] font-semibold text-[var(--gi-editor-text-secondary)]">
                          {t("validationPopoverTitle")}
                        </span>
                        <Show when={hasFixableIssues()}>
                          <Button
                            size="sm"
                            onClick={() => {
                              const currentCatalog = catalog();
                              updateState((draft) => {
                                normalizeGameState(draft, currentCatalog);
                              });
                            }}
                          >
                            {t("fixAll")}
                          </Button>
                        </Show>
                      </div>
                      <Show when={!formValid() && issues().length === 0}>
                        <div class="px-2 py-1.5 text-[12px] text-[var(--gi-editor-danger-text)]">
                          {t("validationFormInvalidHint")}
                        </div>
                      </Show>
                      <For each={issues()}>
                        {(issue) => (
                          <Show
                            when={issue.section}
                            fallback={
                              <div class="w-full text-left px-2.5 py-1.5 rounded-[8px] text-[12px] text-[var(--gi-editor-danger-text)]">
                                {issue.message}
                              </div>
                            }
                          >
                            {(sec) => (
                              <button
                                type="button"
                                onClick={() => {
                                  selectSection(sec());
                                  setShowIssuesPopover(false);
                                }}
                                class="w-full text-left px-2.5 py-1.5 rounded-[8px] text-[12px] text-[var(--gi-editor-danger-text)] hover:bg-[var(--gi-editor-danger-soft)] cursor-pointer transition"
                              >
                                {issue.message}
                              </button>
                            )}
                          </Show>
                        )}
                      </For>
                    </div>
                  </Show>
                </div>
              </Show>

              <DropdownMenu
                items={[
                  {
                    label: t("swapPlayers"),
                    icon: <SwapIcon />,
                    onClick: () => {
                      updateState((draft) => swapPlayers(draft));
                      const cur = selectedSection();
                      if ("who" in cur) {
                        selectSection({ ...cur, who: cur.who === 0 ? 1 : 0 });
                      }
                      notify(t("toast.swappedPlayers"));
                    },
                  },
                  {
                    label: t("prepareNewRound"),
                    icon: <NextRoundIcon />,
                    onClick: () => {
                      updateState((draft) => prepareNewRound(draft));
                      notify(t("toast.newRound"));
                    },
                  },
                  ...(props.shareUrlBuilder
                    ? [
                        {
                          label: t("copyShareLink"),
                          icon: <LinkIcon />,
                          onClick: () => void copyShareLink(),
                        },
                      ]
                    : []),
                  {
                    label: t("openSnapshotModal"),
                    icon: <CodeIcon />,
                    onClick: () => openModal(() => <SnapshotModal />),
                  },
                  {
                    label: t("resetToInitial"),
                    tone: "danger",
                    dividerBefore: true,
                    disabled: !history.isDirty(),
                    onClick: () => {
                      if (history.resetToInitial()) {
                        notify(t("toast.resetInitial"));
                      }
                    },
                  },
                ]}
                footer={
                  <>
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-[11px] text-[var(--gi-editor-text-secondary)]">
                        {t("appearance")}
                      </span>
                      <SegmentedControl
                        size="sm"
                        ariaLabel={t("appearance")}
                        value={theme()}
                        options={[
                          { value: "system" as const, label: t("themeAuto") },
                          { value: "light" as const, label: t("themeLight") },
                          { value: "dark" as const, label: t("themeDark") },
                        ]}
                        onChange={setTheme}
                      />
                    </div>
                    <Show when={!props.locale}>
                      <div class="flex items-center justify-between gap-2">
                        <span class="text-[11px] text-[var(--gi-editor-text-secondary)]">
                          {t("language")}
                        </span>
                        <SegmentedControl
                          size="sm"
                          ariaLabel={t("language")}
                          value={locale()}
                          options={[
                            { value: "zh-CN" as const, label: t("localeZh") },
                            { value: "en" as const, label: t("localeEn") },
                          ]}
                          onChange={setInternalLocale}
                        />
                      </div>
                    </Show>
                  </>
                }
              />

              <Button
                variant="primary"
                size="sm"
                disabled={!formValid() || issues().length > 0}
                onClick={submit}
              >
                {t("done")}
              </Button>
            </div>
          </header>

          <div class="gi-editor-mobile-bar flex-none items-center justify-between gap-2 border-b border-[var(--gi-editor-separator)] bg-[var(--gi-editor-surface)] px-3 py-1.5">
            <SegmentedControl
              size="sm"
              ariaLabel={`${t("paneBoard")} / ${t("paneInspector")}`}
              value={mobilePane()}
              options={[
                { value: "board" as const, label: t("paneBoard") },
                { value: "inspector" as const, label: t("paneInspector") },
              ]}
              onChange={setMobilePane}
            />
            <Show
              when={mobilePane() !== "inspector"}
              fallback={
                <span
                  title={formatSectionLabel(selectedSection(), history.state, locale(), t)}
                  class="min-w-0 truncate rounded-[7px] bg-[var(--gi-editor-zone-bg)] px-2.5 py-1 text-[12px] font-medium text-[var(--gi-editor-text-secondary)]"
                >
                  {formatSectionLabel(selectedSection(), history.state, locale(), t)}
                </span>
              }
            >
              <button
                type="button"
                title={formatSectionLabel(selectedSection(), history.state, locale(), t)}
                onClick={() => setMobilePane("inspector")}
                class="min-w-0 truncate rounded-[7px] bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)] px-2.5 py-1 text-[12px] font-medium text-[var(--gi-editor-text-secondary)] cursor-pointer transition"
              >
                {formatSectionLabel(selectedSection(), history.state, locale(), t)}
              </button>
            </Show>
          </div>

          <div class="gi-editor-split" data-mobile-pane={mobilePane()}>
            <main class="gi-editor-board bg-[var(--gi-editor-bg-canvas)]">
              <BoardCanvas issues={issues()} />
            </main>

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
                          <EntityListPanel
                            target={{ kind: "collection", who: sec().who, area: "pile" }}
                          />
                        )}
                      </Match>
                      <Match when={sectionOfKind(selectedSection(), "hands")}>
                        {(sec) => (
                          <EntityListPanel
                            target={{ kind: "collection", who: sec().who, area: "hands" }}
                          />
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
                          <EntityListPanel
                            target={{ kind: "area", who: sec().who, area: "supports" }}
                          />
                        )}
                      </Match>
                      <Match when={sectionOfKind(selectedSection(), "summons")}>
                        {(sec) => (
                          <EntityListPanel
                            target={{ kind: "area", who: sec().who, area: "summons" }}
                          />
                        )}
                      </Match>
                      <Match when={sectionOfKind(selectedSection(), "combatStatuses")}>
                        {(sec) => (
                          <EntityListPanel
                            target={{ kind: "area", who: sec().who, area: "combatStatuses" }}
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
                  </div>
                )}
              </For>
            </aside>
          </div>
        </form>

        <ModalHost modals={modals()} onClose={closeModal} />

        <Show when={toast()}>
          {(current) => (
            <div
              popover="manual"
              role="status"
              aria-live="polite"
              ref={(el) => {
                if (typeof el.showPopover === "function") {
                  queueMicrotask(() => {
                    if (el.isConnected && !el.matches(":popover-open")) {
                      el.showPopover();
                    }
                  });
                }
              }}
              onClick={() => setToast(null)}
              class="gi-editor-toast flex items-center gap-2 rounded-full border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)]/92 backdrop-blur-xl shadow-[var(--gi-editor-sheet-shadow)] pl-3.5 pr-2 py-1.5 text-[12px] font-medium cursor-pointer"
            >
              <span class="w-1.5 h-1.5 rounded-full bg-[var(--gi-editor-accent)] shrink-0" />
              <span class="truncate">{current().message}</span>
              <Show when={current().undoable && history.canUndo()}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    history.undo();
                    setToast(null);
                  }}
                  class="px-2 py-0.5 rounded-full bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] hover:bg-[var(--gi-editor-accent-ring)] text-[11px] font-semibold transition cursor-pointer shrink-0"
                >
                  {t("undo")}
                </button>
              </Show>
              <button
                type="button"
                aria-label={t("close")}
                onClick={(e) => {
                  e.stopPropagation();
                  setToast(null);
                }}
                class="w-5 h-5 rounded-full inline-flex items-center justify-center text-[var(--gi-editor-text-tertiary)] hover:bg-[var(--gi-editor-control-bg)] hover:text-[var(--gi-editor-text)] transition cursor-pointer shrink-0"
              >
                <CloseIcon class="w-3 h-3" />
              </button>
            </div>
          )}
        </Show>
      </StateEditorContext>
    </div>
  );
}

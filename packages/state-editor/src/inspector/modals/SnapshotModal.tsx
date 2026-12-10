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
  createEffect,
  createMemo,
  createSignal,
  snapshot,
  untrack,
} from "solid-js";
import { type GameState } from "@gi-tcg/core";
import { useStateEditorContext } from "../../context";
import { getDefinitionName } from "../../state/catalog";
import { getPhaseLabel } from "../../state/constants";
import {
  parseStateSnapshot,
  serializeStateSnapshot,
  type SnapshotParseResult,
} from "../../state/snapshot";
import {
  decodeStateUrlToken,
  extractStateTokenFromInput,
} from "../../state/url";
import type { PlayerIndex } from "../../state/types";
import { Button, SegmentedControl } from "../../ui/Controls";
import { CopyIcon, DownloadIcon, LinkIcon, UploadIcon } from "../../ui/Icons";
import { Modal } from "../../ui/Modal";
import { GroupedSection } from "../../ui/Surface";

function summarizePlayers(
  state: GameState,
  who: PlayerIndex,
  locale: "zh-CN" | "en",
  emptyLabel: string,
): string {
  const names = state.players[who].characters
    .filter((char) => char !== null)
    .map((char) => getDefinitionName(char.definition, locale));
  return names.length > 0 ? names.join(" / ") : emptyLabel;
}

export function SnapshotModal(props: { initialTab?: "export" | "import" }) {
  const {
    gameState,
    snapshotVersion,
    locale,
    t,
    notify,
    replaceState,
    copyShareLink,
  } = useStateEditorContext();
  let dialogRef!: HTMLDialogElement;
  let fileInputRef!: HTMLInputElement;
  let decodeSeq = 0;

  const [tab, setTab] = createSignal<"export" | "import">(
    untrack(() => props.initialTab ?? "export"),
  );
  const [importText, setImportText] = createSignal("");
  const [fileError, setFileError] = createSignal<string | null>(null);
  const [tokenResult, setTokenResult] =
    createSignal<SnapshotParseResult | null>(null);

  const tabOptions = createMemo(() => [
    { value: "export" as const, label: t("snapshot.tabExport") },
    { value: "import" as const, label: t("snapshot.tabImport") },
  ]);

  const serializedJson = createMemo(() =>
    tab() === "export"
      ? serializeStateSnapshot(snapshot(gameState()), snapshotVersion())
      : "",
  );

  const currentSummary = createMemo(() => {
    const state = gameState();
    const loc = locale();
    return t("snapshot.summary", {
      round: state.roundNumber,
      phase: getPhaseLabel(state.phase, t),
      p0: summarizePlayers(state, 0, loc, t("unselected")),
      p1: summarizePlayers(state, 1, loc, t("unselected")),
    });
  });

  const extractedToken = createMemo(() =>
    extractStateTokenFromInput(importText()),
  );

  createEffect(extractedToken, (token) => {
    decodeSeq += 1;
    const seq = decodeSeq;
    if (!token) {
      setTokenResult(null);
      return;
    }
    setTokenResult(null);
    const fallbackData = untrack(() => gameState().data);
    void decodeStateUrlToken(token, fallbackData).then((result) => {
      if (seq === decodeSeq) {
        setTokenResult(result);
      }
    });
  });

  const parsedResult = createMemo(() => {
    const raw = importText().trim();
    if (!raw) {
      return null;
    }
    if (extractedToken()) {
      return tokenResult();
    }
    return parseStateSnapshot(raw, gameState().data);
  });

  const parsedPreview = createMemo(() => {
    const result = parsedResult();
    if (!result || !result.ok) {
      return null;
    }
    const loc = locale();
    return {
      summary: t("snapshot.summary", {
        round: result.value.roundNumber,
        phase: getPhaseLabel(result.value.phase, t),
        p0: summarizePlayers(result.value, 0, loc, t("unselected")),
        p1: summarizePlayers(result.value, 1, loc, t("unselected")),
      }),
      version: result.version,
      versionWarning: result.versionWarning,
    };
  });

  const handleCopyJson = async () => {
    const text = serializedJson();
    if (!text) {
      return;
    }
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      notify(t("toast.clipboardFailed"));
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      notify(t("toast.copiedJson"));
    } catch {
      notify(t("toast.clipboardFailed"));
    }
  };

  const handleDownloadJson = () => {
    const text = serializedJson();
    if (!text) {
      return;
    }
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `gi-tcg-state-r${gameState().roundNumber}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleFileChange = async (
    event: Event & { currentTarget: HTMLInputElement },
  ) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) {
      return;
    }
    try {
      setImportText(await file.text());
      setFileError(null);
    } catch {
      setFileError(t("toast.fileReadFailed"));
    }
  };

  const handleApplyImport = () => {
    const result = parsedResult();
    if (!result || !result.ok) {
      return;
    }
    replaceState(
      result.value,
      !result.versionWarning && result.version ? result.version : undefined,
    );
    notify(t("toast.importedSnapshot"));
    dialogRef.close();
  };

  return (
    <Modal
      ref={(el) => {
        dialogRef = el;
      }}
      size="md"
      title={t("snapshot.title")}
      footer={
        <div class="flex flex-wrap items-center justify-between gap-2">
          <Show
            when={tab() === "export"}
            fallback={
              <>
                <Button
                  size="sm"
                  onClick={() => fileInputRef.click()}
                >
                  <UploadIcon class="w-3.5 h-3.5" />
                  <span>{t("snapshot.uploadJson")}</span>
                </Button>
                <div class="flex items-center gap-2">
                  <Button data-close-dialog>{t("cancel")}</Button>
                  <Button
                    variant="primary"
                    disabled={!parsedResult()?.ok}
                    onClick={handleApplyImport}
                  >
                    {t("snapshot.loadButton")}
                  </Button>
                </div>
              </>
            }
          >
            <div class="flex flex-wrap items-center gap-2 ml-auto">
              <Show when={copyShareLink}>
                <Button
                  onClick={() => {
                    void copyShareLink?.();
                  }}
                >
                  <LinkIcon class="w-3.5 h-3.5" />
                  <span>{t("copyShareLink")}</span>
                </Button>
              </Show>
              <Button onClick={handleDownloadJson}>
                <DownloadIcon class="w-3.5 h-3.5" />
                <span>{t("snapshot.downloadJson")}</span>
              </Button>
              <Button variant="primary" onClick={handleCopyJson}>
                <CopyIcon class="w-3.5 h-3.5" />
                <span>{t("snapshot.copyJson")}</span>
              </Button>
            </div>
          </Show>
        </div>
      }
    >
      <div class="space-y-4">
        <div class="flex items-center justify-between gap-3">
          <SegmentedControl
            value={tab()}
            options={tabOptions()}
            onChange={setTab}
          />
        </div>

        <Show
          when={tab() === "export"}
          fallback={
            <div class="space-y-3">
              <input
                ref={(el) => {
                  fileInputRef = el;
                }}
                type="file"
                accept="application/json,.json"
                class="hidden"
                onChange={handleFileChange}
              />

              <textarea
                class="w-full min-h-[220px] rounded-[9px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-input-bg)] shadow-[var(--gi-editor-input-shadow)] px-3 py-2 text-[12px] font-mono text-[var(--gi-editor-text)] placeholder:text-[var(--gi-editor-text-tertiary)] outline-none focus:border-[var(--gi-editor-accent)] focus:ring-[3px] focus:ring-[var(--gi-editor-accent-ring)] transition resize-y gi-editor-scroll"
                value={importText()}
                placeholder={t("snapshot.placeholder")}
                onInput={(event) => {
                  setImportText(event.currentTarget.value);
                  setFileError(null);
                }}
              />

              <Show when={fileError()}>
                {(err) => (
                  <div class="rounded-[10px] border border-[var(--gi-editor-danger)]/30 bg-[var(--gi-editor-danger-soft)] px-3 py-2 text-[12px] text-[var(--gi-editor-danger-text)]">
                    {err()}
                  </div>
                )}
              </Show>

              <Show when={parsedPreview()}>
                {(preview) => (
                  <GroupedSection title={t("snapshot.previewTitle")}>
                    <div class="py-2 space-y-1 text-[12px]">
                      <div class="text-[var(--gi-editor-success-text)]">
                        {preview().summary}
                      </div>
                      <Show when={preview().version}>
                        {(ver) => (
                          <div class="text-[11px] text-[var(--gi-editor-text-secondary)] gi-tabular">
                            {t("versionInfo")}: {ver()}
                          </div>
                        )}
                      </Show>
                      <Show when={preview().versionWarning}>
                        {(warn) => (
                          <div class="text-[11px] text-[var(--gi-editor-warning-text)]">
                            {t("snapshot.versionWarning", { version: warn() })}
                          </div>
                        )}
                      </Show>
                    </div>
                  </GroupedSection>
                )}
              </Show>

              <Show
                when={(() => {
                  const result = parsedResult();
                  return result && !result.ok ? result.error : null;
                })()}
              >
                {(error) => (
                  <div class="rounded-[10px] border border-[var(--gi-editor-danger)]/30 bg-[var(--gi-editor-danger-soft)] px-3 py-2 text-[12px] text-[var(--gi-editor-danger-text)]">
                    {error()}
                  </div>
                )}
              </Show>
            </div>
          }
        >
          <div class="space-y-3">
            <div class="rounded-[9px] border border-[var(--gi-editor-border)] bg-[var(--gi-editor-zone-bg)] px-3 py-2 text-[12px] text-[var(--gi-editor-text-secondary)] flex flex-wrap items-center justify-between gap-2">
              <span>{currentSummary()}</span>
              <span class="text-[11px] text-[var(--gi-editor-text-tertiary)] gi-tabular">
                {t("versionInfo")}: {snapshotVersion()}
              </span>
            </div>
            <textarea
              readonly
              value={serializedJson()}
              onClick={(event) => event.currentTarget.select()}
              class="w-full min-h-[240px] rounded-[9px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-input-bg)] shadow-[var(--gi-editor-input-shadow)] px-3 py-2 text-[11px] font-mono text-[var(--gi-editor-text)] outline-none focus:border-[var(--gi-editor-accent)] focus:ring-[3px] focus:ring-[var(--gi-editor-accent-ring)] transition resize-y gi-editor-scroll"
            />
          </div>
        </Show>
      </div>
    </Modal>
  );
}

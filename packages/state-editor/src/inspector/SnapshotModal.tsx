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

import { Show, createEffect, createMemo, createSignal, snapshot, untrack } from "solid-js";
import type { GameState } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import { getDefinitionName } from "../state/catalog";
import { getPhaseLabel } from "../state/constants";
import { cloneGameState } from "../state/factory";
import {
  decodeStateUrlToken,
  encodeStateUrlToken,
  extractStateTokenFromInput,
  parseStateSnapshot,
  serializeStateSnapshot,
  type SnapshotParseResult,
} from "../state/serialization";
import type { PlayerIndex } from "../state/types";
import {
  Button,
  GroupedSection,
  SegmentedControl,
} from "../ui/Controls";
import { Modal, useModalContext } from "../ui/Dialog";
import { CopyIcon, DownloadIcon, LinkIcon, UploadIcon } from "../ui/Icons";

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
    shareUrlBuilder,
    copyShareLink,
  } = useStateEditorContext();
  const { close } = useModalContext();
  let fileInputRef!: HTMLInputElement;
  let decodeSeq = 0;
  let shareSeq = 0;

  const [tab, setTab] = createSignal<"export" | "import">(
    untrack(() => props.initialTab ?? "export"),
  );
  const [importText, setImportText] = createSignal("");
  const [fileError, setFileError] = createSignal<string | null>(null);
  const [isDecoding, setIsDecoding] = createSignal(false);
  const [tokenResult, setTokenResult] =
    createSignal<SnapshotParseResult | null>(null);
  const [shareUrl, setShareUrl] = createSignal<string | null>(null);

  const serializedJson = createMemo(() =>
    tab() === "export"
      ? serializeStateSnapshot(snapshot(gameState()), snapshotVersion())
      : "",
  );

  createEffect(
    () => (tab() === "export" && shareUrlBuilder ? serializedJson() : ""),
    (json) => {
      shareSeq += 1;
      const seq = shareSeq;
      if (!json || !shareUrlBuilder) {
        setShareUrl(null);
        return;
      }
      const stateCopy = cloneGameState(untrack(() => snapshot(gameState())));
      const version = untrack(() => snapshotVersion());
      void encodeStateUrlToken(stateCopy, version)
        .then((token) => {
          if (seq === shareSeq) {
            setShareUrl(shareUrlBuilder(token));
          }
        })
        .catch(() => {
          if (seq === shareSeq) {
            setShareUrl(null);
          }
        });
    },
  );

  const extractedToken = createMemo(() =>
    extractStateTokenFromInput(importText()),
  );

  createEffect(extractedToken, (token) => {
    decodeSeq += 1;
    const seq = decodeSeq;
    if (!token) {
      setIsDecoding(false);
      setTokenResult(null);
      return;
    }
    setIsDecoding(true);
    setTokenResult(null);
    const fallbackData = untrack(() => gameState().data);
    void decodeStateUrlToken(token, fallbackData).then((result) => {
      if (seq === decodeSeq) {
        setIsDecoding(false);
        setTokenResult(result);
      }
    });
  });

  const parsedResult = createMemo(() => {
    const raw = importText().trim();
    if (!raw) {
      return null;
    }
    return extractedToken()
      ? tokenResult()
      : parseStateSnapshot(raw, gameState().data);
  });

  const parsedSummary = createMemo(() => {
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

  const readFile = async (file: File) => {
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
    close();
  };

  return (
    <Modal
      size="md"
      title={t("snapshot.title")}
      footer={
        <Show
          when={tab() === "export"}
          fallback={
            <>
              <Button onClick={() => fileInputRef.click()}>
                <UploadIcon />
                <span>{t("snapshot.uploadJson")}</span>
              </Button>
              <div class="flex items-center gap-2 ml-auto">
                <Button onClick={close}>{t("cancel")}</Button>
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
          <Show when={copyShareLink}>
            <Button onClick={() => void copyShareLink?.()}>
              <LinkIcon />
              <span>{t("copyShareLink")}</span>
            </Button>
          </Show>
          <Button onClick={handleDownloadJson}>
            <DownloadIcon />
            <span>{t("snapshot.downloadJson")}</span>
          </Button>
          <Button variant="primary" onClick={handleCopyJson}>
            <CopyIcon />
            <span>{t("snapshot.copyJson")}</span>
          </Button>
        </Show>
      }
    >
      <div class="space-y-4">
        <SegmentedControl
          ariaLabel={t("snapshot.title")}
          value={tab()}
          options={[
            { value: "export" as const, label: t("snapshot.tabExport") },
            { value: "import" as const, label: t("snapshot.tabImport") },
          ]}
          onChange={setTab}
        />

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
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (file) {
                    void readFile(file);
                  }
                }}
              />
              <textarea
                rows={10}
                aria-label={t("snapshot.tabImport")}
                value={importText()}
                placeholder={t("snapshot.placeholder")}
                onDragOver={(e) => {
                  if (e.dataTransfer?.types.includes("Files")) {
                    e.preventDefault();
                  }
                }}
                onDrop={(e) => {
                  const file = e.dataTransfer?.files?.[0];
                  if (file) {
                    e.preventDefault();
                    void readFile(file);
                  }
                }}
                onInput={(e) => {
                  setImportText(e.currentTarget.value);
                  setFileError(null);
                }}
                class="w-full p-3 rounded-[9px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-input-bg)] font-mono text-[12px] outline-none focus:border-[var(--gi-editor-accent)] focus:ring-2 focus:ring-[var(--gi-editor-accent-ring)] resize-y"
              />
              <div class="text-[11px] text-[var(--gi-editor-text-tertiary)]">
                {t("snapshot.dropJsonHint")}
              </div>
              <Show when={fileError()}>
                {(err) => (
                  <div
                    role="alert"
                    class="p-2.5 rounded-[8px] bg-[var(--gi-editor-danger-soft)] text-[12px] text-[var(--gi-editor-danger-text)]"
                  >
                    {err()}
                  </div>
                )}
              </Show>
              <Show when={isDecoding()}>
                <div class="text-[12px] text-[var(--gi-editor-text-secondary)]">
                  {t("snapshot.decodingToken")}
                </div>
              </Show>
              <Show when={parsedSummary()}>
                {(preview) => (
                  <GroupedSection title={t("snapshot.previewTitle")}>
                    <div class="p-3 space-y-1 text-[12px]">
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
                  const r = parsedResult();
                  return r && !r.ok ? r.error : null;
                })()}
              >
                {(err) => (
                  <div
                    role="alert"
                    class="p-2.5 rounded-[8px] bg-[var(--gi-editor-danger-soft)] text-[12px] text-[var(--gi-editor-danger-text)]"
                  >
                    {err()}
                  </div>
                )}
              </Show>
            </div>
          }
        >
          <div class="space-y-3">
            <div class="p-2.5 rounded-[9px] border border-[var(--gi-editor-border)] bg-[var(--gi-editor-zone-bg)] text-[12px] text-[var(--gi-editor-text-secondary)] flex flex-wrap items-center justify-between gap-2">
              <span>
                {t("snapshot.summary", {
                  round: gameState().roundNumber,
                  phase: getPhaseLabel(gameState().phase, t),
                  p0: summarizePlayers(gameState(), 0, locale(), t("unselected")),
                  p1: summarizePlayers(gameState(), 1, locale(), t("unselected")),
                })}
              </span>
              <span class="text-[11px] text-[var(--gi-editor-text-tertiary)] gi-tabular">
                {t("versionInfo")}: {snapshotVersion()}
              </span>
            </div>
            <Show when={shareUrl()}>
              {(url) => (
                <div class="p-2.5 rounded-[9px] border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] space-y-1">
                  <div class="flex items-center justify-between text-[11px] text-[var(--gi-editor-text-secondary)]">
                    <span class="font-semibold">{t("snapshot.shareLinkTitle")}</span>
                    <span class="gi-tabular">
                      {t("snapshot.shareLinkChars", { length: url().length })}
                    </span>
                  </div>
                  <input
                    type="text"
                    readonly
                    aria-label={t("snapshot.shareLinkTitle")}
                    value={url()}
                    onClick={(e) => e.currentTarget.select()}
                    class="w-full h-8 rounded-[8px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-input-bg)] px-2.5 text-[11px] font-mono outline-none focus:border-[var(--gi-editor-accent)] focus:ring-[3px] focus:ring-[var(--gi-editor-accent-ring)] transition"
                  />
                </div>
              )}
            </Show>
            <textarea
              readonly
              aria-label={t("snapshot.tabExport")}
              rows={11}
              value={serializedJson()}
              onClick={(e) => e.currentTarget.select()}
              class="w-full p-3 rounded-[9px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-input-bg)] font-mono text-[11px] outline-none focus:border-[var(--gi-editor-accent)] focus:ring-[3px] focus:ring-[var(--gi-editor-accent-ring)] transition resize-y"
            />
          </div>
        </Show>
      </div>
    </Modal>
  );
}

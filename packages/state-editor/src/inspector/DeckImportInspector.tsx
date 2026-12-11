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

import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import type { CharacterDefinition, EntityDefinition } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import { formatDeckImportError } from "../i18n";
import {
  encodePlayerDeckShareCode,
  getDefinitionName,
  getImageUrl,
  parseDeckShareCode,
} from "../state/catalog";
import { importDeck } from "../state/ops";
import type { PlayerIndex } from "../state/types";
import {
  Button,
  FormRow,
  GroupedSection,
  InspectorHeader,
  SegmentedControl,
  Switch,
} from "../ui/Controls";
import { CopyIcon } from "../ui/Icons";

export function DeckImportInspector(props: { who: PlayerIndex }) {
  const { gameState, updateState, locale, notify, t } = useStateEditorContext();
  const [shareCode, setShareCode] = createSignal("");
  const [importCharacters, setImportCharacters] = createSignal(true);
  const [importInitialPile, setImportInitialPile] = createSignal(true);
  const [importPile, setImportPile] = createSignal(true);
  const [importError, setImportError] = createSignal<string | null>(null);
  const [importSuccess, setImportSuccess] = createSignal(false);
  const [exportSource, setExportSource] = createSignal<
    "initialPile" | "currentCards"
  >("initialPile");

  createEffect(
    () => props.who,
    () => {
      setShareCode("");
      setImportError(null);
      setImportSuccess(false);
    },
  );

  const player = () => gameState().players[props.who];
  const exportedDeck = createMemo(() =>
    encodePlayerDeckShareCode(player(), exportSource()),
  );
  const exportErrorText = () => {
    const result = exportedDeck();
    if (result.ok) {
      return null;
    }
    switch (result.reason) {
      case "incompleteCharacters":
        return t("exportIncompleteChars");
      case "invalidCardCount":
        return t("exportInvalidCardCount", { count: result.count });
      case "encodeFailed":
        return t("exportEncodeFailed", { message: result.message });
    }
  };

  const handleCopyShareCode = async () => {
    const result = exportedDeck();
    if (!result.ok) {
      return;
    }
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      notify(t("toast.clipboardFailed"));
      return;
    }
    try {
      await navigator.clipboard.writeText(result.code);
      notify(t("toast.copiedShareCode", { who: props.who }));
    } catch {
      notify(t("toast.clipboardFailed"));
    }
  };

  const parsedDeck = createMemo(() => {
    const code = shareCode().trim();
    if (!code) {
      return null;
    }
    const res = parseDeckShareCode(code, gameState().data, {
      validateCharacters: false,
      validateCards: false,
    });
    return res.ok ? res.value : null;
  });

  const characterDefinitions = createMemo(() => {
    const deck = parsedDeck();
    if (!deck) {
      return [];
    }
    return deck.characters
      .map((id) => gameState().data.characters.get(id))
      .filter((def): def is CharacterDefinition => Boolean(def));
  });

  const cardDefinitions = createMemo(() => {
    const deck = parsedDeck();
    if (!deck) {
      return [];
    }
    return deck.cards
      .map((id) => gameState().data.entities.get(id))
      .filter((def): def is EntityDefinition => Boolean(def));
  });

  const unknownCount = createMemo(() => {
    const deck = parsedDeck();
    if (!deck) {
      return 0;
    }
    return (
      deck.characters.filter((id) => !gameState().data.characters.has(id))
        .length +
      deck.cards.filter((id) => !gameState().data.entities.has(id)).length
    );
  });

  const handleImport = () => {
    if (!importCharacters() && !importInitialPile() && !importPile()) {
      return;
    }
    setImportSuccess(false);
    const result = parseDeckShareCode(shareCode(), gameState().data, {
      validateCharacters: importCharacters(),
      validateCards: importInitialPile() || importPile(),
    });
    if (!result.ok) {
      setImportError(formatDeckImportError(result.error, t));
      return;
    }
    const who = props.who;
    const options = {
      importCharacters: importCharacters(),
      importInitialPile: importInitialPile(),
      importPile: importPile(),
    };
    updateState((draft) => importDeck(draft, who, result.value, options));
    setImportError(null);
    setImportSuccess(true);
  };

  return (
    <div class="space-y-5">
      <InspectorHeader title={t("deckImportTitle", { who: props.who })} />

      <GroupedSection title={t("shareCodeTitle")}>
        <div class="p-3">
          <textarea
            aria-label={t("shareCodeTitle")}
            class="w-full min-h-[84px] rounded-[8px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-input-bg)] px-3 py-2 text-[12px] font-mono text-[var(--gi-editor-text)] placeholder:text-[var(--gi-editor-text-tertiary)] outline-none focus:border-[var(--gi-editor-accent)] focus:ring-[3px] focus:ring-[var(--gi-editor-accent-ring)] transition resize-y"
            value={shareCode()}
            placeholder={t("shareCodePlaceholder")}
            onInput={(e) => {
              setShareCode(e.currentTarget.value);
              setImportError(null);
              setImportSuccess(false);
            }}
          />
        </div>
      </GroupedSection>

      <Show when={parsedDeck()}>
        <GroupedSection
          title={`${t("previewTitle")} (${characterDefinitions().length} / ${cardDefinitions().length})`}
        >
          <div class="p-3 space-y-3">
            <Show when={characterDefinitions().length > 0}>
              <div class="flex items-center justify-center gap-3">
                <For each={characterDefinitions()}>
                  {(char) => {
                    const name = () => getDefinitionName(char, locale());
                    return (
                      <div class="flex flex-col items-center gap-1">
                        <img
                          src={getImageUrl(char, "icon")}
                          alt={name()}
                          title={name()}
                          class="w-12 h-12 rounded-full object-cover border border-[var(--gi-editor-border-strong)]"
                        />
                        <span
                          title={name()}
                          class="text-[11px] text-[var(--gi-editor-text-secondary)] truncate max-w-[72px]"
                        >
                          {name()}
                        </span>
                      </div>
                    );
                  }}
                </For>
              </div>
            </Show>

            <Show when={unknownCount() > 0}>
              <div class="rounded-[8px] border border-[var(--gi-editor-warning)]/35 bg-[var(--gi-editor-warning-soft)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--gi-editor-warning-text)]">
                {t("deckPreviewUnknownIds", { count: unknownCount() })}
              </div>
            </Show>

            <Show when={cardDefinitions().length > 0}>
              <div class="grid grid-cols-[repeat(auto-fill,minmax(38px,1fr))] gap-1">
                <For each={cardDefinitions()}>
                  {(card) => (
                    <img
                      src={getImageUrl(card, "card")}
                      alt={getDefinitionName(card, locale())}
                      title={getDefinitionName(card, locale())}
                      class="aspect-[7/12] w-full rounded-[4px] object-cover border border-[var(--gi-editor-border)]"
                    />
                  )}
                </For>
              </div>
            </Show>
          </div>
        </GroupedSection>
      </Show>

      <GroupedSection title={t("overwriteScope")}>
        <FormRow label={t("overwriteCharacters")}>
          <Switch
            ariaLabel={t("overwriteCharacters")}
            checked={importCharacters()}
            onChange={setImportCharacters}
          />
        </FormRow>
        <FormRow label={t("overwriteInitialPile")}>
          <Switch
            ariaLabel={t("overwriteInitialPile")}
            checked={importInitialPile()}
            onChange={setImportInitialPile}
          />
        </FormRow>
        <FormRow label={t("overwritePile")}>
          <Switch
            ariaLabel={t("overwritePile")}
            checked={importPile()}
            onChange={setImportPile}
          />
        </FormRow>
      </GroupedSection>

      <Button
        variant="accentSoft"
        class="w-full"
        disabled={
          shareCode().trim().length === 0 ||
          (!importCharacters() && !importInitialPile() && !importPile())
        }
        onClick={handleImport}
      >
        {t("importShareCode")}
      </Button>

      <Show when={importError()}>
        <div
          role="alert"
          class="rounded-[10px] border border-[var(--gi-editor-danger)]/30 bg-[var(--gi-editor-danger-soft)] px-3 py-2 text-[12px] text-[var(--gi-editor-danger-text)]"
        >
          {importError()}
        </div>
      </Show>

      <Show when={importSuccess()}>
        <div
          role="status"
          class="rounded-[10px] border border-[var(--gi-editor-success)]/30 bg-[var(--gi-editor-success-soft)] px-3 py-2 text-[12px] text-[var(--gi-editor-success-text)]"
        >
          {t("importSuccess", { who: props.who })}
        </div>
      </Show>

      <GroupedSection title={t("exportShareCodeTitle")}>
        <div class="p-3 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <SegmentedControl
              size="sm"
              ariaLabel={t("exportShareCodeTitle")}
              value={exportSource()}
              options={[
                { value: "initialPile" as const, label: t("exportSourceInitial") },
                { value: "currentCards" as const, label: t("exportSourceCurrent") },
              ]}
              onChange={setExportSource}
            />
            <Button
              size="sm"
              disabled={!exportedDeck().ok}
              onClick={handleCopyShareCode}
            >
              <CopyIcon />
              <span>{t("copyShareCode")}</span>
            </Button>
          </div>
          <Show
            when={(() => {
              const res = exportedDeck();
              return res.ok ? res.code : null;
            })()}
            fallback={
              <div class="text-[12px] text-[var(--gi-editor-text-tertiary)]">
                {exportErrorText()}
              </div>
            }
          >
            {(code) => (
              <input
                type="text"
                readonly
                aria-label={t("exportShareCodeTitle")}
                value={code()}
                onClick={(e) => e.currentTarget.select()}
                class="w-full h-8 rounded-[8px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-input-bg)] px-2.5 text-[12px] font-mono outline-none focus:border-[var(--gi-editor-accent)] focus:ring-[3px] focus:ring-[var(--gi-editor-accent-ring)] transition"
              />
            )}
          </Show>
        </div>
      </GroupedSection>
    </div>
  );
}

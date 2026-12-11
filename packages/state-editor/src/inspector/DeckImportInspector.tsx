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
  getImageUrl,
  parseDeckShareCode,
} from "../state/assets";
import { getDefinitionName } from "../state/catalog";
import { importDeck } from "../state/mutations";
import type { PlayerIndex } from "../state/types";
import { Button, FormRow, SegmentedControl, Switch } from "../ui/Controls";
import { CopyIcon } from "../ui/Icons";
import { GroupedSection, InspectorHeader } from "../ui/Surface";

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
  const exportSourceOptions = createMemo(() => [
    { value: "initialPile" as const, label: t("exportSourceInitial") },
    { value: "currentCards" as const, label: t("exportSourceCurrent") },
  ]);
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

  const parsedResult = createMemo(() => {
    const code = shareCode().trim();
    return code
      ? parseDeckShareCode(code, gameState().data, {
          validateCharacters: false,
          validateCards: false,
        })
      : null;
  });

  const parsedDeck = createMemo(() => {
    const result = parsedResult();
    return result?.ok ? result.value : null;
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
    const missingChars = deck.characters.filter(
      (id) => !gameState().data.characters.has(id),
    ).length;
    const missingCards = deck.cards.filter(
      (id) => !gameState().data.entities.has(id),
    ).length;
    return missingChars + missingCards;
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
        <textarea
          class="w-full min-h-[84px] rounded-[7px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-input-bg)] shadow-[var(--gi-editor-input-shadow)] px-3 py-2 text-[12px] font-mono text-[var(--gi-editor-text)] placeholder:text-[var(--gi-editor-text-tertiary)] outline-none focus:border-[var(--gi-editor-accent)] focus:ring-[3px] focus:ring-[var(--gi-editor-accent-ring)] transition resize-y"
          value={shareCode()}
          placeholder={t("shareCodePlaceholder")}
          onInput={(event) => {
            setShareCode(event.currentTarget.value);
            setImportError(null);
            setImportSuccess(false);
          }}
        />
      </GroupedSection>

      <Show when={parsedDeck()}>
        <GroupedSection
          title={t("previewTitle")}
          description={t("previewDesc", {
            characters: characterDefinitions().length,
            cards: cardDefinitions().length,
          })}
        >
          <div class="space-y-3">
            <Show when={characterDefinitions().length > 0}>
              <div class="flex items-center justify-center gap-3">
                <For each={characterDefinitions()}>
                  {(character) => {
                    const name = () => getDefinitionName(character, locale());
                    return (
                      <div class="flex flex-col items-center gap-1">
                        <div class="w-12 h-12 rounded-full overflow-hidden border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-subtle)]">
                          <img
                            src={getImageUrl(character, "icon")}
                            alt={name()}
                            title={name()}
                            class="w-full h-full object-cover block"
                            loading="lazy"
                          />
                        </div>
                        <span class="text-[11px] text-[var(--gi-editor-text-secondary)] truncate max-w-[72px]">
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
              <div class="grid grid-cols-[repeat(auto-fill,minmax(clamp(34px,7.5cqi,56px),1fr))] gap-1">
                <For each={cardDefinitions()}>
                  {(card) => {
                    const name = () => getDefinitionName(card, locale());
                    return (
                      <div class="aspect-[7/12] rounded-[4px] overflow-hidden border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)]">
                        <img
                          src={getImageUrl(card, "card")}
                          alt={name()}
                          title={name()}
                          class="w-full h-full object-cover object-center block"
                          loading="lazy"
                        />
                      </div>
                    );
                  }}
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
        variant="primary"
        class="w-full py-2"
        disabled={
          shareCode().trim().length === 0 ||
          (!importCharacters() && !importInitialPile() && !importPile())
        }
        onClick={handleImport}
      >
        {t("importShareCode")}
      </Button>

      <Show when={importError()}>
        <div class="rounded-[10px] border border-[var(--gi-editor-danger)]/30 bg-[var(--gi-editor-danger-soft)] px-3 py-2 text-[12px] text-[var(--gi-editor-danger-text)]">
          {importError()}
        </div>
      </Show>

      <Show when={importSuccess()}>
        <div class="rounded-[10px] border border-[var(--gi-editor-success)]/30 bg-[var(--gi-editor-success-soft)] px-3 py-2 text-[12px] text-[var(--gi-editor-success-text)]">
          {t("importSuccess", { who: props.who })}
        </div>
      </Show>

      <GroupedSection title={t("exportShareCodeTitle")}>
        <div class="py-2 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <SegmentedControl
              size="sm"
              value={exportSource()}
              options={exportSourceOptions()}
              onChange={setExportSource}
            />
            <Button
              size="sm"
              variant="accentSoft"
              disabled={!exportedDeck().ok}
              onClick={handleCopyShareCode}
            >
              <CopyIcon class="w-3.5 h-3.5" />
              <span>{t("copyShareCode")}</span>
            </Button>
          </div>
          <Show
            when={(() => {
              const result = exportedDeck();
              return result.ok ? result.code : null;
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
                value={code()}
                onClick={(event) => event.currentTarget.select()}
                class="w-full h-[32px] rounded-[7px] border border-[var(--gi-editor-border)] bg-[var(--gi-editor-input-bg)] px-2.5 text-[12px] font-mono text-[var(--gi-editor-text)] outline-none focus:border-[var(--gi-editor-accent)]"
              />
            )}
          </Show>
        </div>
      </GroupedSection>
    </div>
  );
}

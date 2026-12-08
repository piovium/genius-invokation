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

import { For, Show, createMemo, createSignal } from "solid-js";
import type { CharacterDefinition, EntityDefinition } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import { decodeDeckShareCode, getImageUrl } from "../state/assets";
import { getDefinitionName } from "../state/catalog";
import { importDeckToPlayer } from "../state/mutations";
import type { PlayerIndex } from "../state/types";
import { Button, FormRow, Switch } from "../ui/Controls";
import { GroupedSection, InspectorHeader } from "../ui/Surface";

export function DeckImportInspector(props: { who: PlayerIndex }) {
  const { gameState, updateState, locale, t } = useStateEditorContext();
  const [shareCode, setShareCode] = createSignal("");
  const [importCharacters, setImportCharacters] = createSignal(true);
  const [importInitialPile, setImportInitialPile] = createSignal(true);
  const [importPile, setImportPile] = createSignal(true);
  const [importError, setImportError] = createSignal<string | null>(null);
  const [importSuccess, setImportSuccess] = createSignal(false);

  const parsedDeck = createMemo(() => {
    const code = shareCode().trim();
    if (!code) {
      return null;
    }
    try {
      return decodeDeckShareCode(code);
    } catch {
      return null;
    }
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

  const handleImport = () => {
    setImportSuccess(false);
    try {
      const deck = decodeDeckShareCode(shareCode());
      if (deck.characters.length !== 3) {
        throw new Error(t("errInvalidCharCount"));
      }
      const data = gameState().data;
      for (const id of deck.characters) {
        if (!data.characters.get(id)) {
          throw new Error(t("errUnknownCharacter", { id }));
        }
      }
      for (const id of deck.cards) {
        if (!data.entities.get(id)) {
          throw new Error(t("errUnknownCard", { id }));
        }
      }
      const who = props.who;
      const options = {
        importCharacters: importCharacters(),
        importInitialPile: importInitialPile(),
        importPile: importPile(),
      };
      updateState((draft) => importDeckToPlayer(draft, who, deck, options));
      setImportError(null);
      setImportSuccess(true);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : String(error));
    }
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

            <Show when={cardDefinitions().length > 0}>
              <div class="grid grid-cols-10 gap-1">
                <For each={cardDefinitions()}>
                  {(card) => {
                    const name = () => getDefinitionName(card, locale());
                    return (
                      <div class="aspect-[3/4] rounded-[4px] overflow-hidden border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)]">
                        <img
                          src={getImageUrl(card, "card")}
                          alt={name()}
                          title={name()}
                          class="w-full h-full object-cover block"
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
        disabled={shareCode().trim().length === 0}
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
    </div>
  );
}

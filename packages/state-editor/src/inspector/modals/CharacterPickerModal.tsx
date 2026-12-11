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
import type { CharacterDefinition, CharacterTag } from "@gi-tcg/core";
import { useStateEditorContext } from "../../context";
import { formatCharacterTagLabel } from "../../i18n";
import { getImageUrl, matchesSearch } from "../../state/assets";
import { getCharacterTagSummary } from "../../state/catalog";
import { CHARACTER_TAG_CATEGORIES } from "../../state/constants";
import { Button, EmptyState, SearchInput } from "../../ui/Controls";
import { Modal, useModalContext } from "../../ui/Modal";
import { createPickerGridNavigation } from "./pickerNavigation";

function TagFilterRow<const T extends CharacterTag>(props: {
  title: string;
  tags: readonly T[];
  selectedTags: ReadonlySet<CharacterTag>;
  onToggle: (tag: NoInfer<T>) => void;
}) {
  const { t } = useStateEditorContext();
  return (
    <div class="flex flex-wrap items-center gap-1.5">
      <span class="w-12 shrink-0 text-[11px] font-semibold text-[var(--gi-editor-text-tertiary)]">
        {props.title}
      </span>
      <For each={props.tags}>
        {(tag) => {
          const active = () => props.selectedTags.has(tag);
          return (
            <button
              type="button"
              onClick={() => props.onToggle(tag)}
              class={[
                "px-2.5 py-1 rounded-full text-[11px] font-medium border transition cursor-pointer",
                active()
                  ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                  : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)]",
              ]}
            >
              {formatCharacterTagLabel(tag, t)}
            </button>
          );
        }}
      </For>
    </div>
  );
}

export function CharacterPickerModal(props: {
  excludedDefinitionIds: ReadonlySet<number>;
  currentDefinitionId?: number;
  allowedDefinitionIds?: readonly number[];
  onSelect: (definition: CharacterDefinition) => void;
}) {
  const { catalog, t } = useStateEditorContext();
  const modalCtx = useModalContext();
  let searchInputRef: HTMLInputElement | undefined;
  const [query, setQuery] = createSignal("");
  const [selectedTags, setSelectedTags] = createSignal<ReadonlySet<CharacterTag>>(
    new Set(),
  );
  const [showAllCharacters, setShowAllCharacters] = createSignal(false);

  const hasFormScope = () =>
    Boolean(props.allowedDefinitionIds && props.allowedDefinitionIds.length > 0);
  const allowedSet = createMemo(() =>
    props.allowedDefinitionIds ? new Set(props.allowedDefinitionIds) : null,
  );

  const toggleTag = (tag: CharacterTag) => {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) {
        next.delete(tag);
      } else {
        next.add(tag);
      }
      return next;
    });
    searchInputRef?.focus();
  };

  const filteredCharacters = createMemo(() => {
    const q = query();
    const tags = selectedTags();
    const restricted =
      hasFormScope() && !showAllCharacters() ? allowedSet() : null;
    return catalog().characters.filter((char) => {
      if (restricted) {
        if (!restricted.has(char.definition.id)) {
          return false;
        }
      } else if (
        props.excludedDefinitionIds.has(char.definition.id) &&
        char.definition.id !== props.currentDefinitionId
      ) {
        return false;
      }
      if (!matchesSearch(char, q)) {
        return false;
      }
      if (tags.size === 0) {
        return true;
      }
      return Array.from(tags).every((tag) =>
        char.definition.tags.includes(tag),
      );
    });
  });

  const nav = createPickerGridNavigation({
    itemCount: () => filteredCharacters().length,
    filterKey: () => [query(), selectedTags(), showAllCharacters()] as const,
    allowHorizontal: () => query().length === 0,
  });

  const handleEnter = () => {
    const target =
      filteredCharacters()[nav.highlightedIndex()] ?? filteredCharacters()[0];
    if (target) {
      props.onSelect(target.definition);
      modalCtx.close?.();
    }
  };

  return (
    <Modal
      size="lg"
      title={t("characterPickerTitle")}
      footer={
        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] text-[var(--gi-editor-text-tertiary)]">
            {t("pickerKeyboardHint")}
          </span>
          <Show when={hasFormScope()}>
            <Button
              size="sm"
              variant={showAllCharacters() ? "accentSoft" : "default"}
              onClick={() => {
                setShowAllCharacters((prev) => !prev);
                searchInputRef?.focus();
              }}
            >
              {showAllCharacters()
                ? t("transformFormsOnly")
                : t("showAllCharacters")}
            </Button>
          </Show>
        </div>
      }
    >
      <div class="space-y-4" onKeyDown={nav.handleKeyDown}>
        <SearchInput
          ref={(el) => {
            searchInputRef = el;
          }}
          autofocus
          value={query()}
          onInput={setQuery}
          onEnter={handleEnter}
          placeholder={t("characterSearchPlaceholder")}
        />

        <Show when={!hasFormScope() || showAllCharacters()}>
          <div class="space-y-2 rounded-[12px] border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] p-3">
            <TagFilterRow
              title={t("filterElement")}
              tags={CHARACTER_TAG_CATEGORIES.element}
              selectedTags={selectedTags()}
              onToggle={toggleTag}
            />
            <TagFilterRow
              title={t("filterWeapon")}
              tags={CHARACTER_TAG_CATEGORIES.weapon}
              selectedTags={selectedTags()}
              onToggle={toggleTag}
            />
            <TagFilterRow
              title={t("filterNation")}
              tags={CHARACTER_TAG_CATEGORIES.nation}
              selectedTags={selectedTags()}
              onToggle={toggleTag}
            />

            <Show when={selectedTags().size > 0}>
              <div class="flex items-center justify-between pt-2 border-t border-[var(--gi-editor-separator)]">
                <span class="text-[11px] text-[var(--gi-editor-text-secondary)] gi-tabular">
                  {t("selectedTagsCount", { count: selectedTags().size })}
                </span>
                <Button
                  size="sm"
                  variant="subtle"
                  onClick={() => {
                    setSelectedTags(new Set<CharacterTag>());
                    searchInputRef?.focus();
                  }}
                >
                  {t("clearFilters")}
                </Button>
              </div>
            </Show>
          </div>
        </Show>

        <div class="text-[12px] text-[var(--gi-editor-text-secondary)] gi-tabular">
          {t("foundCharactersCount", { count: filteredCharacters().length })}
        </div>

        <div
          ref={nav.setGridRef}
          class="h-[clamp(260px,48dvh,760px)] overflow-y-auto pr-1 gi-editor-scroll"
        >
          <Show
            when={filteredCharacters().length > 0}
            fallback={
              <EmptyState
                title={t("noMatchingCharacters")}
                description={t("noMatchingCharactersDesc")}
              />
            }
          >
            <div
              class="grid gap-2.5 p-0.5"
              style={{
                "grid-template-columns":
                  "repeat(auto-fill, minmax(clamp(88px, 6vw, 144px), 1fr))",
              }}
            >
              <For each={filteredCharacters()}>
                {(char, index) => {
                  const tagSummary = () =>
                    getCharacterTagSummary(char.definition, t);
                  const isHighlighted = () => nav.highlightedIndex() === index();
                  return (
                    <button
                      type="button"
                      data-picker-index={index()}
                      data-close-dialog
                      onMouseEnter={() => nav.onItemHover(index())}
                      onClick={() => props.onSelect(char.definition)}
                      class={[
                        "group flex flex-col items-center gap-1.5 p-2.5 rounded-[11px] border text-center transition cursor-pointer",
                        isHighlighted()
                          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
                          : char.id === props.currentDefinitionId
                            ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)]"
                            : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] hover:border-[var(--gi-editor-accent)] hover:bg-[var(--gi-editor-surface-subtle)]",
                      ]}
                    >
                      <div class="w-14 h-14 rounded-full overflow-hidden border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-subtle)]">
                        <img
                          src={getImageUrl(char, "icon")}
                          alt={char.name}
                          class="w-full h-full object-cover block group-hover:scale-105 transition-transform"
                          loading="lazy"
                        />
                      </div>
                      <div class="w-full min-w-0">
                        <div class="text-[12px] font-medium text-[var(--gi-editor-text)] truncate">
                          {char.name}
                        </div>
                        <div class="text-[10px] text-[var(--gi-editor-text-tertiary)] truncate gi-tabular">
                          #{char.id}
                          {tagSummary() ? ` · ${tagSummary()}` : ""}
                        </div>
                      </div>
                    </button>
                  );
                }}
              </For>
            </div>
          </Show>
        </div>
      </div>
    </Modal>
  );
}

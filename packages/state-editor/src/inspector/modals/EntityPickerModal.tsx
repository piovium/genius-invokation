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
import type { EntityDefinition, EntityTag, EntityType } from "@gi-tcg/core";
import { useStateEditorContext } from "../../context";
import { formatEntityTypeLabel, formatTagLabel } from "../../i18n";
import { getImageUrl, matchesSearch } from "../../state/assets";
import { ALL_ENTITY_FILTER_TAGS } from "../../state/constants";
import { Button, EmptyState, SearchInput } from "../../ui/Controls";
import { Modal } from "../../ui/Modal";
import { resolveGridArrowIndex } from "./pickerNavigation";

const DEFAULT_MAX_RESULTS = 60;

export function EntityPickerModal(props: {
  ref?: HTMLDialogElement | ((el: HTMLDialogElement) => void);
  multiSelect?: boolean;
  statusText?: string;
  isAtLimit?: boolean;
  type: EntityType | "cardEntities" | "characterEntities";
  onSelect: (definition: EntityDefinition) => void;
  showTypeFilter?: boolean;
  showTagFilter?: boolean;
  availableTags?: readonly EntityTag[];
  maxResults?: number;
}) {
  const { catalog, t } = useStateEditorContext();
  let dialogRef!: HTMLDialogElement;
  let gridContainerRef!: HTMLDivElement;
  const [query, setQuery] = createSignal("");
  const [selectedType, setSelectedType] = createSignal<EntityType | null>(null);
  const [selectedTags, setSelectedTags] = createSignal<ReadonlySet<EntityTag>>(
    new Set(),
  );
  const [selectedOther, setSelectedOther] = createSignal(false);
  const [highlightedIndex, setHighlightedIndex] = createSignal(0);
  const [addedCounts, setAddedCounts] = createSignal<ReadonlyMap<number, number>>(
    new Map(),
  );
  let highlightFromKeyboard = false;

  const totalAdded = createMemo(() =>
    addedCounts()
      .values()
      .reduce((sum, count) => sum + count, 0),
  );

  createEffect(
    () => Boolean(props.multiSelect && props.isAtLimit),
    (limited) => {
      if (limited && dialogRef?.open) {
        dialogRef.close();
      }
    },
  );

  const availableTypes = createMemo<EntityType[]>(() => {
    if (props.type === "cardEntities") {
      return ["eventCard", "equipment", "support"];
    }
    if (props.type === "characterEntities") {
      return ["status", "equipment"];
    }
    return [props.type];
  });

  const availableTags = createMemo(() => {
    if (props.availableTags && props.availableTags.length > 0) {
      return props.availableTags;
    }
    return ALL_ENTITY_FILTER_TAGS;
  });

  const availableTagSet = createMemo(() => new Set(availableTags()));

  const isTagFiltering = () => selectedTags().size > 0 || selectedOther();
  const isFiltered = () =>
    isTagFiltering() || selectedType() !== null || query().trim().length > 0;
  const maxResults = () => props.maxResults ?? DEFAULT_MAX_RESULTS;

  const filteredCards = createMemo(() => {
    const q = query().trim();
    const type = selectedType();
    const tags = selectedTags();
    const otherSelected = selectedOther();
    const known = availableTagSet();
    const cards = catalog().entitiesByType[props.type] ?? [];

    return cards
      .values()
      .filter((card) => !q || matchesSearch(card, q))
      .filter((card) => !type || card.definition.type === type)
      .filter((card) => {
        if (otherSelected) {
          return !card.definition.tags.some((tag) => known.has(tag));
        }
        if (tags.size > 0) {
          return card.definition.tags.some((tag) => tags.has(tag));
        }
        return true;
      })
      .toArray();
  });

  const displayedCards = createMemo(() => {
    const results = filteredCards();
    if (isFiltered()) {
      return results;
    }
    return results.slice(0, maxResults());
  });

  const hasMoreResults = () =>
    !isFiltered() && filteredCards().length > maxResults();

  const toggleTag = (tag: EntityTag) => {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) {
        next.delete(tag);
      } else {
        next.add(tag);
      }
      return next;
    });
  };

  const selectCard = (definition: EntityDefinition) => {
    if (props.multiSelect && props.isAtLimit) {
      return;
    }
    props.onSelect(definition);
    if (props.multiSelect) {
      setAddedCounts((prev) => {
        const next = new Map(prev);
        next.set(definition.id, (next.get(definition.id) ?? 0) + 1);
        return next;
      });
    }
  };

  const handleEnter = () => {
    const target = displayedCards()[highlightedIndex()] ?? displayedCards()[0];
    if (!target) {
      return;
    }
    selectCard(target.definition);
  };

  createEffect(
    () => [query(), selectedType(), selectedTags(), selectedOther()] as const,
    () => {
      setHighlightedIndex(0);
      if (gridContainerRef) {
        gridContainerRef.scrollTop = 0;
      }
    },
  );

  createEffect(
    () => displayedCards().length,
    (len) => {
      if (len === 0) {
        setHighlightedIndex(0);
      } else if (highlightedIndex() >= len) {
        setHighlightedIndex(len - 1);
      }
    },
  );

  createEffect(
    () => highlightedIndex(),
    (idx) => {
      if (!highlightFromKeyboard) {
        return;
      }
      highlightFromKeyboard = false;
      const el = gridContainerRef?.querySelector(`[data-picker-index="${idx}"]`);
      if (el instanceof HTMLElement) {
        el.scrollIntoView({ block: "nearest" });
      }
    },
  );

  const handleSearchKeyDown = (event: KeyboardEvent) => {
    const next = resolveGridArrowIndex({
      container: gridContainerRef,
      current: highlightedIndex(),
      key: event.key,
      total: displayedCards().length,
      allowHorizontal: query().length === 0,
    });
    if (next !== null) {
      event.preventDefault();
      highlightFromKeyboard = true;
      setHighlightedIndex(next);
    }
  };

  return (
    <Modal
      ref={(el) => {
        dialogRef = el;
        if (typeof props.ref === "function") {
          props.ref(el);
        }
      }}
      size="lg"
      title={t("entityPickerTitle")}
      footer={
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-center gap-2 text-[12px] text-[var(--gi-editor-text-secondary)] gi-tabular">
            <Show
              when={props.multiSelect}
              fallback={
                <span class="text-[11px] text-[var(--gi-editor-text-tertiary)]">
                  {t("pickerKeyboardHint")}
                </span>
              }
            >
              <Show when={props.statusText}>
                <span>{props.statusText}</span>
              </Show>
              <Show when={totalAdded() > 0}>
                <span class="px-2 py-0.5 rounded-full bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] font-medium">
                  {t("pickerAddedCount", { count: totalAdded() })}
                </span>
              </Show>
              <span class="hidden sm:inline text-[11px] text-[var(--gi-editor-text-tertiary)]">
                · {t("pickerKeyboardHint")}
              </span>
            </Show>
          </div>
          <Show when={props.multiSelect}>
            <Button variant="primary" data-close-dialog>
              {t("done")}
            </Button>
          </Show>
        </div>
      }
    >
      <div class="space-y-4">
        <SearchInput
          autofocus
          value={query()}
          onInput={setQuery}
          onEnter={handleEnter}
          onKeyDown={handleSearchKeyDown}
          placeholder={t("entitySearchPlaceholder")}
        />

        <Show
          when={
            (props.showTypeFilter !== false && availableTypes().length > 1) ||
            (props.showTagFilter !== false && availableTags().length > 0)
          }
        >
          <div class="space-y-2.5 rounded-[12px] border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] p-3">
            <Show
              when={props.showTypeFilter !== false && availableTypes().length > 1}
            >
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="w-12 shrink-0 text-[11px] font-semibold text-[var(--gi-editor-text-tertiary)]">
                  {t("filterType")}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedType(null)}
                  class={[
                    "px-2.5 py-1 rounded-full text-[11px] font-medium border transition cursor-pointer",
                    selectedType() === null
                      ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                      : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)]",
                  ]}
                >
                  {t("all")}
                </button>
                <For each={availableTypes()}>
                  {(type) => (
                    <button
                      type="button"
                      onClick={() => setSelectedType(type)}
                      class={[
                        "px-2.5 py-1 rounded-full text-[11px] font-medium border transition cursor-pointer",
                        selectedType() === type
                          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                          : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)]",
                      ]}
                    >
                      {formatEntityTypeLabel(type, t)}
                    </button>
                  )}
                </For>
              </div>
            </Show>

            <Show
              when={props.showTagFilter !== false && availableTags().length > 0}
            >
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="w-12 shrink-0 text-[11px] font-semibold text-[var(--gi-editor-text-tertiary)]">
                  {t("filterTag")}
                </span>
                <For each={availableTags()}>
                  {(tag) => (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOther(false);
                        toggleTag(tag);
                      }}
                      class={[
                        "px-2.5 py-1 rounded-full text-[11px] font-medium border transition cursor-pointer",
                        selectedTags().has(tag)
                          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                          : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)]",
                      ]}
                    >
                      {formatTagLabel(tag, t) || tag}
                    </button>
                  )}
                </For>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTags(new Set<EntityTag>());
                    setSelectedOther((prev) => !prev);
                  }}
                  class={[
                    "px-2.5 py-1 rounded-full text-[11px] font-medium border transition cursor-pointer",
                    selectedOther()
                      ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                      : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)]",
                  ]}
                >
                  {t("other")}
                </button>
              </div>
            </Show>

            <Show when={selectedType() !== null || isTagFiltering()}>
              <div class="flex items-center justify-between pt-2 border-t border-[var(--gi-editor-separator)]">
                <span class="text-[11px] text-[var(--gi-editor-text-secondary)] gi-tabular">
                  {t("foundResultsCount", { count: filteredCards().length })}
                </span>
                <Button
                  size="sm"
                  variant="subtle"
                  onClick={() => {
                    setSelectedType(null);
                    setSelectedTags(new Set<EntityTag>());
                    setSelectedOther(false);
                  }}
                >
                  {t("clearFilters")}
                </Button>
              </div>
            </Show>
          </div>
        </Show>

        <div class="text-[12px] text-[var(--gi-editor-text-secondary)] gi-tabular">
          {t("foundResultsCount", { count: filteredCards().length })}
          <Show when={hasMoreResults()}>
            <span class="ml-2 text-[var(--gi-editor-warning-text)]">
              {t("truncatedResultsHint", { max: maxResults() })}
            </span>
          </Show>
        </div>

        <div
          ref={gridContainerRef}
          class="h-[clamp(260px,48dvh,760px)] overflow-y-auto pr-1 gi-editor-scroll"
        >
          <Show
            when={displayedCards().length > 0}
            fallback={
              <EmptyState
                title={t("noMatchingCards")}
                description={t("noMatchingCardsDesc")}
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
              <For each={displayedCards()}>
                {(card, index) => {
                  const cardMode =
                    card.definition.type === "status" ||
                    card.definition.type === "combatStatus"
                      ? "icon"
                      : "card";
                  const previewAspectClass =
                    cardMode === "icon"
                      ? "aspect-square w-14"
                      : props.type === "support" ||
                          props.type === "summon" ||
                          card.definition.type === "summon"
                        ? "aspect-[28/33]"
                        : "aspect-[7/12]";
                  const addedCount = () => addedCounts().get(card.id) ?? 0;
                  const isHighlighted = () => highlightedIndex() === index();
                  return (
                    <button
                      type="button"
                      data-picker-index={index()}
                      onMouseEnter={() => {
                        highlightFromKeyboard = false;
                        setHighlightedIndex(index());
                      }}
                      onClick={() => selectCard(card.definition)}
                      class={[
                        "relative group flex flex-col items-center gap-1.5 p-2 rounded-[11px] border transition cursor-pointer",
                        isHighlighted()
                          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
                          : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] hover:border-[var(--gi-editor-accent)] hover:bg-[var(--gi-editor-surface-subtle)]",
                      ]}
                    >
                      <Show when={addedCount() > 0}>
                        <span class="absolute top-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded-full bg-[var(--gi-editor-accent)] text-white text-[10px] font-semibold leading-none shadow-xs gi-tabular">
                          +{addedCount()}
                        </span>
                      </Show>
                      <div
                        class={[
                          "w-full rounded-[7px] overflow-hidden bg-[var(--gi-editor-surface-subtle)]",
                          previewAspectClass,
                        ]}
                      >
                        <img
                          src={getImageUrl(card.definition, cardMode)}
                          alt={card.name}
                          class="w-full h-full object-cover object-center block group-hover:scale-105 transition-transform"
                          loading="lazy"
                        />
                      </div>
                      <div class="w-full text-center min-w-0">
                        <div class="text-[12px] font-medium text-[var(--gi-editor-text)] truncate">
                          {card.name}
                        </div>
                        <div class="text-[10px] text-[var(--gi-editor-text-tertiary)] gi-tabular">
                          #{card.id}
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

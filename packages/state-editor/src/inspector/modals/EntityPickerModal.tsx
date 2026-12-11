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
import type {
  CharacterState,
  EntityDefinition,
  EntityTag,
  EntityType,
} from "@gi-tcg/core";
import { useStateEditorContext } from "../../context";
import { formatEntityTypeLabel, formatTagLabel } from "../../i18n";
import { getImageUrl, matchesSearch } from "../../state/assets";
import { ALL_ENTITY_FILTER_TAGS } from "../../state/constants";
import {
  getBaseCharacterId,
  getEquipmentInvalidity,
  getRelatedCharacterIdFromEntityId,
} from "../../state/rules";
import { Badge, Button, EmptyState, SearchInput } from "../../ui/Controls";
import { Modal, useModalContext } from "../../ui/Modal";
import { createPickerGridNavigation } from "./pickerNavigation";

const DEFAULT_MAX_RESULTS = 60;

export function EntityPickerModal(props: {
  multiSelect?: boolean;
  statusText?: string;
  isAtLimit?: boolean;
  type: EntityType | "cardEntities" | "characterEntities";
  characterContext?: CharacterState;
  onSelect: (definition: EntityDefinition) => boolean | void;
  showTypeFilter?: boolean;
  showTagFilter?: boolean;
  availableTags?: readonly EntityTag[];
  maxResults?: number;
}) {
  const { gameState, catalog, t } = useStateEditorContext();
  const modalCtx = useModalContext();
  let searchInputRef: HTMLInputElement | undefined;
  const [query, setQuery] = createSignal("");
  const [selectedType, setSelectedType] = createSignal<EntityType | null>(null);
  const [selectedTags, setSelectedTags] = createSignal<ReadonlySet<EntityTag>>(
    new Set(),
  );
  const [selectedOther, setSelectedOther] = createSignal(false);
  const [teamRelatedOnly, setTeamRelatedOnly] = createSignal(false);
  const [showAll, setShowAll] = createSignal(false);
  const [keepOpen, setKeepOpen] = createSignal(false);
  const [addedCounts, setAddedCounts] = createSignal<ReadonlyMap<number, number>>(
    new Map(),
  );

  const totalAdded = createMemo(() =>
    addedCounts()
      .values()
      .reduce((sum, count) => sum + count, 0),
  );

  createEffect(
    () => Boolean(props.multiSelect && props.isAtLimit),
    (limited) => {
      if (limited) {
        modalCtx.close?.();
      }
    },
  );

  const teamBaseCharacterIds = createMemo(() => {
    if (props.characterContext) {
      return new Set([getBaseCharacterId(props.characterContext.definition.id)]);
    }
    return new Set(
      gameState().players.flatMap((player) =>
        player.characters
          .filter((ch) => Boolean(ch))
          .map((ch) => getBaseCharacterId(ch.definition.id)),
      ),
    );
  });

  const equippedIds = createMemo(() =>
    new Set(props.characterContext?.entities.map((e) => e.definition.id) ?? []),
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
    isTagFiltering() ||
    selectedType() !== null ||
    teamRelatedOnly() ||
    query().trim().length > 0;
  const maxResults = () => props.maxResults ?? DEFAULT_MAX_RESULTS;

  const filteredCards = createMemo(() => {
    const q = query().trim();
    const type = selectedType();
    const tags = selectedTags();
    const otherSelected = selectedOther();
    const known = availableTagSet();
    const teamOnly = teamRelatedOnly();
    const teamIds = teamBaseCharacterIds();
    const cards = catalog().entitiesByType[props.type] ?? [];

    return cards
      .values()
      .filter((card) => !q || matchesSearch(card, q))
      .filter((card) => !type || card.definition.type === type)
      .filter((card) => {
        if (!teamOnly) {
          return true;
        }
        const related = getRelatedCharacterIdFromEntityId(card.id);
        return related !== null && teamIds.has(getBaseCharacterId(related));
      })
      .filter((card) => {
        if (otherSelected) {
          return !card.definition.tags.some((tag) => known.has(tag));
        }
        if (tags.size > 0) {
          return Array.from(tags).every((tag) =>
            card.definition.tags.includes(tag),
          );
        }
        return true;
      })
      .toArray();
  });

  const displayedCards = createMemo(() => {
    const results = filteredCards();
    if (isFiltered() || showAll()) {
      return results;
    }
    return results.slice(0, maxResults());
  });

  const hasMoreResults = () =>
    !isFiltered() && !showAll() && filteredCards().length > maxResults();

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
    searchInputRef?.focus();
  };

  const nav = createPickerGridNavigation({
    itemCount: () => displayedCards().length,
    filterKey: () =>
      [
        query(),
        selectedType(),
        selectedTags(),
        selectedOther(),
        teamRelatedOnly(),
      ] as const,
    allowHorizontal: () => query().length === 0,
  });

  const selectCard = (definition: EntityDefinition, shiftKey = false) => {
    if (props.multiSelect && props.isAtLimit) {
      return;
    }
    const result = props.onSelect(definition);
    if (result === false) {
      return;
    }
    setAddedCounts((prev) => {
      const next = new Map(prev);
      next.set(definition.id, (next.get(definition.id) ?? 0) + 1);
      return next;
    });
    if (!props.multiSelect && !keepOpen() && !shiftKey) {
      modalCtx.close?.();
    }
  };

  const handleEnter = () => {
    const target =
      displayedCards()[nav.highlightedIndex()] ?? displayedCards()[0];
    if (!target) {
      return;
    }
    selectCard(target.definition);
  };

  return (
    <Modal
      size="lg"
      title={t("entityPickerTitle")}
      footer={
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2 text-[12px] text-[var(--gi-editor-text-secondary)] gi-tabular">
            <Show when={props.multiSelect && props.statusText}>
              <span>{props.statusText}</span>
            </Show>
            <Show when={totalAdded() > 0}>
              <span class="px-2 py-0.5 rounded-full bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] font-medium">
                {t("pickerAddedCount", { count: totalAdded() })}
              </span>
            </Show>
            <Show when={!props.multiSelect}>
              <label class="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--gi-editor-text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={keepOpen()}
                  onChange={(event) => {
                    setKeepOpen(event.currentTarget.checked);
                    searchInputRef?.focus();
                  }}
                  class="rounded accent-[var(--gi-editor-accent)] cursor-pointer"
                />
                <span>{t("keepOpenMultiAdd")}</span>
              </label>
            </Show>
            <span class="hidden sm:inline text-[11px] text-[var(--gi-editor-text-tertiary)]">
              · {t("pickerKeyboardHint")}
            </span>
          </div>
          <Show when={props.multiSelect || keepOpen()}>
            <Button variant="primary" data-close-dialog>
              {t("done")}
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
          placeholder={t("entitySearchPlaceholder")}
        />

        <Show
          when={
            (props.showTypeFilter !== false && availableTypes().length > 1) ||
            (props.showTagFilter !== false && availableTags().length > 0) ||
            teamBaseCharacterIds().size > 0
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
                  onClick={() => {
                    setSelectedType(null);
                    searchInputRef?.focus();
                  }}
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
                      onClick={() => {
                        setSelectedType(type);
                        searchInputRef?.focus();
                      }}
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
                <Show when={teamBaseCharacterIds().size > 0}>
                  <button
                    type="button"
                    onClick={() => {
                      setTeamRelatedOnly((prev) => !prev);
                      searchInputRef?.focus();
                    }}
                    class={[
                      "px-2.5 py-1 rounded-full text-[11px] font-medium border transition cursor-pointer",
                      teamRelatedOnly()
                        ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                        : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)]",
                    ]}
                  >
                    {t("filterTeamRelated")}
                  </button>
                </Show>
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
                    searchInputRef?.focus();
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

            <Show when={selectedType() !== null || isTagFiltering() || teamRelatedOnly()}>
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
                    setTeamRelatedOnly(false);
                    searchInputRef?.focus();
                  }}
                >
                  {t("clearFilters")}
                </Button>
              </div>
            </Show>
          </div>
        </Show>

        <div class="flex flex-wrap items-center gap-2 text-[12px] text-[var(--gi-editor-text-secondary)] gi-tabular">
          <span>{t("foundResultsCount", { count: filteredCards().length })}</span>
          <Show when={hasMoreResults()}>
            <span class="text-[var(--gi-editor-warning-text)]">
              {t("truncatedResultsHint", { max: maxResults() })}
            </span>
            <Button
              size="sm"
              variant="accentSoft"
              onClick={() => setShowAll(true)}
            >
              {t("showAllResults", { count: filteredCards().length })}
            </Button>
          </Show>
        </div>

        <div
          ref={nav.setGridRef}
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
                  const isHighlighted = () => nav.highlightedIndex() === index();
                  const invalidity = () =>
                    props.characterContext &&
                    card.definition.type === "equipment"
                      ? getEquipmentInvalidity(
                          card.definition,
                          props.characterContext.definition,
                        )
                      : null;
                  const isEquipped = () => equippedIds().has(card.id);

                  return (
                    <button
                      type="button"
                      data-picker-index={index()}
                      onMouseEnter={() => nav.onItemHover(index())}
                      onClick={(event) =>
                        selectCard(card.definition, event.shiftKey)
                      }
                      class={[
                        "relative group flex flex-col items-center gap-1.5 p-2 rounded-[11px] border transition cursor-pointer",
                        invalidity() ? "opacity-50" : "",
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
                      <Show when={invalidity() || isEquipped()}>
                        <div class="absolute top-1.5 left-1.5 z-10">
                          <Badge tone={invalidity() ? "danger" : "accent"}>
                            {invalidity()
                              ? t("incompatibleEquipment")
                              : t("alreadyEquipped")}
                          </Badge>
                        </div>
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

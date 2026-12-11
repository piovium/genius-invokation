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
  AttachmentDefinition,
  CharacterDefinition,
  CharacterState,
  EntityDefinition,
  EntityTag,
  EntityType,
} from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import { formatEntityTypeLabel, formatTagLabel } from "../i18n";
import {
  getCharacterTagSummary,
  getDefinitionTypeLabel,
  getImageUrl,
  matchesSearch,
} from "../state/catalog";
import { ALL_ENTITY_FILTER_TAGS } from "../state/constants";
import {
  getBaseCharacterId,
  getEquipmentInvalidity,
  getRelatedCharacterIdFromEntityId,
} from "../state/ops";
import type { AssetOption } from "../state/types";
import { Badge, Button, EmptyState, SearchInput, Switch } from "../ui/Controls";
import { Modal, useModalContext } from "../ui/Dialog";

export type CatalogPickerProps =
  | {
      readonly kind: "character";
      readonly title: string;
      readonly allowedDefinitionIds?: readonly number[];
      readonly onSelect: (definition: CharacterDefinition) => void;
    }
  | {
      readonly kind: "attachment";
      readonly title: string;
      readonly onSelect: (definition: AttachmentDefinition) => void;
    }
  | {
      readonly kind: "entity";
      readonly title?: string;
      readonly entityType: EntityType | "cardEntities" | "characterEntities";
      readonly characterContext?: CharacterState;
      readonly showTypeFilter?: boolean;
      readonly showTagFilter?: boolean;
      readonly availableTags?: readonly EntityTag[];
      readonly multiSelect?: boolean;
      readonly statusText?: string;
      readonly isAtLimit?: boolean;
      readonly maxResults?: number;
      readonly onSelect: (definition: EntityDefinition) => boolean | void;
    };

export function CatalogPickerModal(props: CatalogPickerProps) {
  const { gameState, catalog, t } = useStateEditorContext();
  const { close } = useModalContext();

  const [query, setQuery] = createSignal("");
  const [selectedType, setSelectedType] = createSignal<EntityType | null>(null);
  const [selectedTags, setSelectedTags] = createSignal<ReadonlySet<EntityTag>>(
    new Set(),
  );
  const [teamRelatedOnly, setTeamRelatedOnly] = createSignal(false);
  const [showAll, setShowAll] = createSignal(false);
  const [showAllCharacters, setShowAllCharacters] = createSignal(false);
  const [keepOpen, setKeepOpen] = createSignal(false);
  const [addedCounts, setAddedCounts] = createSignal<ReadonlyMap<number, number>>(
    new Map(),
  );

  createEffect(
    () => Boolean(props.kind === "entity" && props.multiSelect && props.isAtLimit),
    (limited) => {
      if (limited) {
        close();
      }
    },
  );

  const maxResults = () => (props.kind === "entity" ? props.maxResults ?? 60 : 80);

  const entityTypes = createMemo<EntityType[]>(() => {
    if (props.kind !== "entity") {
      return [];
    }
    if (props.entityType === "cardEntities") {
      return ["eventCard", "equipment", "support"];
    }
    if (props.entityType === "characterEntities") {
      return ["status", "equipment"];
    }
    return [props.entityType];
  });

  const tagOptions = createMemo(() => {
    if (props.kind !== "entity") {
      return [];
    }
    return props.availableTags && props.availableTags.length > 0
      ? props.availableTags
      : ALL_ENTITY_FILTER_TAGS;
  });

  const teamBaseIds = createMemo(() => {
    if (props.kind === "entity" && props.characterContext) {
      return new Set([getBaseCharacterId(props.characterContext.definition.id)]);
    }
    return new Set(
      gameState().players.flatMap((p) =>
        p.characters
          .filter((c) => Boolean(c))
          .map((c) => getBaseCharacterId(c.definition.id)),
      ),
    );
  });

  const equippedIds = createMemo(() =>
    props.kind === "entity" && props.characterContext
      ? new Set(props.characterContext.entities.map((e) => e.definition.id))
      : new Set<number>(),
  );

  const filteredItems = createMemo(() => {
    const q = query().trim();
    if (props.kind === "character") {
      const restricted =
        !showAllCharacters() &&
        props.allowedDefinitionIds &&
        props.allowedDefinitionIds.length > 0
          ? new Set(props.allowedDefinitionIds)
          : null;
      return catalog().characters.filter(
        (item) => (!restricted || restricted.has(item.id)) && (!q || matchesSearch(item, q)),
      );
    }
    if (props.kind === "attachment") {
      return catalog().attachments.filter((item) => !q || matchesSearch(item, q));
    }

    const typeFilter = selectedType();
    const tags = selectedTags();
    const teamOnly = teamRelatedOnly();
    const teamIds = teamBaseIds();
    const source = catalog().entitiesByType[props.entityType] ?? [];

    return source.filter((card) => {
      if (q && !matchesSearch(card, q)) {
        return false;
      }
      if (typeFilter && card.definition.type !== typeFilter) {
        return false;
      }
      if (teamOnly) {
        const rel = getRelatedCharacterIdFromEntityId(card.id);
        if (rel === null || !teamIds.has(getBaseCharacterId(rel))) {
          return false;
        }
      }
      if (tags.size > 0 && !Array.from(tags).every((tag) => card.definition.tags.includes(tag))) {
        return false;
      }
      return true;
    });
  });

  const isFiltered = () =>
    query().trim().length > 0 ||
    selectedType() !== null ||
    selectedTags().size > 0 ||
    teamRelatedOnly();

  const displayedItems = createMemo(() =>
    showAll() || isFiltered()
      ? filteredItems()
      : filteredItems().slice(0, maxResults()),
  );

  const selectItem = (
    option: AssetOption<
      CharacterDefinition | AttachmentDefinition | EntityDefinition
    >,
  ) => {
    if (props.kind === "character") {
      props.onSelect(option.definition as CharacterDefinition);
      close();
      return;
    }
    if (props.kind === "attachment") {
      props.onSelect(option.definition as AttachmentDefinition);
      close();
      return;
    }
    const def = option.definition as EntityDefinition;
    const accepted = props.onSelect(def);
    const shouldStayOpen = Boolean(props.multiSelect || keepOpen());
    if (accepted !== false) {
      setAddedCounts((prev) => {
        const next = new Map(prev);
        next.set(def.id, (next.get(def.id) ?? 0) + 1);
        return next;
      });
    }
    if (!shouldStayOpen && accepted !== false) {
      close();
    }
  };

  const modalTitle = () => {
    if (props.kind !== "entity") {
      return props.title;
    }
    return (
      props.title ??
      t("selectEntityTitle", {
        type:
          props.entityType === "cardEntities"
            ? t("cardEntitiesType")
            : props.entityType === "characterEntities"
              ? t("characterEntitiesType")
              : formatEntityTypeLabel(props.entityType, t),
      })
    );
  };

  const totalAdded = createMemo(() =>
    Array.from(addedCounts().values()).reduce((sum, n) => sum + n, 0),
  );

  return (
    <Modal
      title={modalTitle()}
      subtitle={
        props.kind === "entity"
          ? [props.statusText, totalAdded() > 0 ? t("addedCountBadge", { count: totalAdded() }) : ""]
              .filter(Boolean)
              .join(" · ")
          : undefined
      }
      size="lg"
      footer={
        <>
          <Show when={props.kind === "entity" && !props.multiSelect}>
            <div class="mr-auto inline-flex items-center gap-2">
              <Switch
                ariaLabel={t("keepOpenMultiAdd")}
                checked={keepOpen()}
                onChange={setKeepOpen}
              />
              <span
                onClick={() => setKeepOpen((v) => !v)}
                class="text-[12px] text-[var(--gi-editor-text-secondary)] cursor-pointer select-none"
              >
                {t("keepOpenMultiAdd")}
              </span>
            </div>
          </Show>
          <Show
            when={
              props.kind === "character" &&
              props.allowedDefinitionIds &&
              props.allowedDefinitionIds.length > 0 &&
              !showAllCharacters()
            }
          >
            <Button
              size="sm"
              class="mr-auto"
              onClick={() => setShowAllCharacters(true)}
            >
              {t("showAllCharacters")}
            </Button>
          </Show>
          <Show
            when={(props.kind === "entity" && props.multiSelect) || (keepOpen() && totalAdded() > 0)}
            fallback={<Button onClick={close}>{t("cancel")}</Button>}
          >
            <Button variant="primary" onClick={close}>
              {t("done")}
            </Button>
          </Show>
        </>
      }
    >
      <div class="space-y-3">
        <SearchInput
          autofocus
          value={query()}
          onInput={setQuery}
          onEnter={() => {
            const first = displayedItems()[0];
            if (first) {
              selectItem(first);
            }
          }}
          placeholder={t("searchPlaceholder")}
        />

        <Show when={props.kind === "entity"}>
          <div class="space-y-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <Show when={(props.kind === "entity" && props.showTypeFilter !== false) && entityTypes().length > 1}>
                <Button
                  size="sm"
                  aria-pressed={selectedType() === null ? "true" : "false"}
                  variant={selectedType() === null ? "accentSoft" : "default"}
                  onClick={() => setSelectedType(null)}
                >
                  {t("all")}
                </Button>
                <For each={entityTypes()}>
                  {(et) => (
                    <Button
                      size="sm"
                      aria-pressed={selectedType() === et ? "true" : "false"}
                      variant={selectedType() === et ? "accentSoft" : "default"}
                      onClick={() => setSelectedType(selectedType() === et ? null : et)}
                    >
                      {formatEntityTypeLabel(et, t)}
                    </Button>
                  )}
                </For>
              </Show>

              <Button
                size="sm"
                aria-pressed={teamRelatedOnly() ? "true" : "false"}
                variant={teamRelatedOnly() ? "accentSoft" : "default"}
                onClick={() => setTeamRelatedOnly((v) => !v)}
              >
                {t("teamRelatedOnly")}
              </Button>
            </div>

            <Show when={props.kind === "entity" && props.showTagFilter && tagOptions().length > 0}>
              <div class="flex items-center gap-1.5 overflow-x-auto pb-1 gi-editor-scroll">
                <For each={tagOptions()}>
                  {(tag) => {
                    const active = () => selectedTags().has(tag);
                    return (
                      <button
                        type="button"
                        aria-pressed={active() ? "true" : "false"}
                        onClick={() =>
                          setSelectedTags((prev) => {
                            const next = new Set(prev);
                            if (next.has(tag)) {
                              next.delete(tag);
                            } else {
                              next.add(tag);
                            }
                            return next;
                          })
                        }
                        class={[
                          "px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition cursor-pointer shrink-0",
                          active()
                            ? "bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] border-[var(--gi-editor-accent)]/35"
                            : "bg-[var(--gi-editor-surface)] text-[var(--gi-editor-text-secondary)] border-[var(--gi-editor-border)] hover:border-[var(--gi-editor-border-strong)]",
                        ]}
                      >
                        {formatTagLabel(tag, t)}
                      </button>
                    );
                  }}
                </For>
              </div>
            </Show>
          </div>
        </Show>

        <Show
          when={displayedItems().length > 0}
          fallback={
            <EmptyState
              framed
              title={t("noMatches")}
              action={
                isFiltered() ? (
                  <Button
                    size="sm"
                    variant="accentSoft"
                    onClick={() => {
                      setQuery("");
                      setSelectedType(null);
                      setSelectedTags(new Set<EntityTag>());
                      setTeamRelatedOnly(false);
                    }}
                  >
                    {t("clearFilters")}
                  </Button>
                ) : undefined
              }
            />
          }
        >
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
            <For each={displayedItems()}>
              {(option, idx) => {
                const isStatusOrAttach = () =>
                  props.kind === "attachment" ||
                  (props.kind === "entity" &&
                    ((option.definition as EntityDefinition).type === "status" ||
                      (option.definition as EntityDefinition).type === "combatStatus"));
                const incompatibility = () =>
                  props.kind === "entity" &&
                  props.characterContext &&
                  (option.definition as EntityDefinition).type === "equipment"
                    ? getEquipmentInvalidity(
                        option.definition as EntityDefinition,
                        props.characterContext.definition,
                      )
                    : null;
                const equipped = () => equippedIds().has(option.id);
                const added = () => addedCounts().get(option.id) ?? 0;
                const isEnterMatch = () => query().trim().length > 0 && idx() === 0;

                return (
                  <button
                    type="button"
                    onClick={() => selectItem(option)}
                    class={[
                      "p-2 rounded-[10px] border hover:border-[var(--gi-editor-accent)] hover:bg-[var(--gi-editor-accent-soft)] text-left transition flex flex-col gap-1.5 cursor-pointer relative",
                      isEnterMatch()
                        ? "border-[var(--gi-editor-accent)]/60 bg-[var(--gi-editor-accent-soft)]/50"
                        : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)]",
                    ]}
                  >
                    <Show when={added() > 0}>
                      <span class="absolute top-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded-full bg-[var(--gi-editor-accent)] text-white text-[10px] font-bold gi-tabular">
                        +{added()}
                      </span>
                    </Show>
                    <div
                      class={[
                        "w-full rounded-[6px] overflow-hidden bg-black/15 flex items-center justify-center",
                        isStatusOrAttach() ? "h-16" : "aspect-[7/12]",
                      ]}
                    >
                      <img
                        src={getImageUrl(
                          option.definition,
                          isStatusOrAttach() ? "icon" : "card",
                        )}
                        alt={option.name}
                        loading="lazy"
                        class={
                          isStatusOrAttach()
                            ? "w-12 h-12 object-contain"
                            : "w-full h-full object-cover"
                        }
                      />
                    </div>
                    <div
                      title={option.name}
                      class="text-[12px] font-semibold leading-tight truncate"
                    >
                      {option.name}
                    </div>
                    <div class="flex items-center flex-wrap gap-1">
                      <span class="text-[10px] text-[var(--gi-editor-text-tertiary)] gi-tabular">
                        #{option.id}
                      </span>
                      <Show when={props.kind === "character"}>
                        <Badge>
                          {getCharacterTagSummary(
                            option.definition as CharacterDefinition,
                            t,
                          )}
                        </Badge>
                      </Show>
                      <Show when={props.kind === "entity"}>
                        <Badge>
                          {getDefinitionTypeLabel(
                            option.definition as EntityDefinition,
                            t,
                          )}
                        </Badge>
                      </Show>
                      <Show when={equipped()}>
                        <Badge tone="accent">{t("equippedBadge")}</Badge>
                      </Show>
                      <Show when={incompatibility()}>
                        {(inc) => (
                          <Badge tone="danger">
                            {t(
                              inc() === "weapon"
                                ? "incompatibleWeaponBadge"
                                : "incompatibleTalentBadge",
                            )}
                          </Badge>
                        )}
                      </Show>
                    </div>
                  </button>
                );
              }}
            </For>
          </div>

          <Show
            when={!showAll() && !isFiltered() && filteredItems().length > displayedItems().length}
          >
            <div class="flex justify-center pt-1">
              <Button size="sm" onClick={() => setShowAll(true)}>
                {t("showAllResults", { count: filteredItems().length })}
              </Button>
            </div>
          </Show>
        </Show>
      </div>
    </Modal>
  );
}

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
import type { CharacterState, EntityDefinition, EntityState } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import { getDefinitionName, getEntityVisibleVarBadges, getImageUrl } from "../state/catalog";
import {
  CARD_ENTITY_FILTER_TAGS,
  CHARACTER_ENTITY_FILTER_TAGS,
  COMBAT_STATUS_FILTER_TAGS,
  SUPPORT_FILTER_TAGS,
  SUMMON_FILTER_TAGS,
} from "../state/constants";
import {
  addEntity,
  canEquipToCharacter,
  cloneEntity,
  drawTopCard,
  equipEntityToCharacter,
  findDuplicateDefinitionIndex,
  findExistingCategoryConflict,
  getCharacter,
  getEntityList,
  getEntityListLimit,
  getEquipmentCategory,
  getEquipmentInvalidity,
  isConflictEquipmentCategory,
  moveEntity,
  removeEntity,
  shuffleList,
  syncInitialPileFromPile,
  syncPileFromInitialPile,
} from "../state/ops";
import type { EntityListTarget, PlayerIndex } from "../state/types";
import {
  AddRowButton,
  Badge,
  Button,
  DisclosureSection,
  DropdownMenu,
  EmptyState,
  GroupedSection,
  InspectorHeader,
  SearchInput,
  type ActionMenuItem,
} from "../ui/Controls";
import { ConfirmModal } from "../ui/Dialog";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronRightIcon,
  CopyIcon,
  TrashIcon,
} from "../ui/Icons";
import { CatalogPickerModal } from "./CatalogPickerModal";
import { DetailModal } from "./DetailModal";

export function EntityListPanel(props: {
  target: EntityListTarget;
  characterContext?: CharacterState;
  disabled?: boolean;
}) {
  const { gameState, updateState, openModal, selectSection, locale, notify, t } =
    useStateEditorContext();
  const [filterQuery, setFilterQuery] = createSignal("");

  const isCollection = () => props.target.kind === "collection";
  const isPile = () =>
    props.target.kind === "collection" && props.target.area === "pile";
  const isHands = () =>
    props.target.kind === "collection" && props.target.area === "hands";
  const isArea = () => props.target.kind === "area";
  const isCharEntities = () => props.target.kind === "characterEntities";

  createEffect(
    () =>
      props.target.kind === "characterEntities"
        ? `char:${props.target.characterId}`
        : `${props.target.kind}:${props.target.who}:${props.target.area}`,
    () => {
      setFilterQuery("");
    },
  );

  const items = () => getEntityList(gameState(), props.target) ?? [];
  const limit = () => getEntityListLimit(gameState(), props.target);
  const atLimit = () => {
    const max = limit();
    return typeof max === "number" && items().length >= max;
  };

  const normalizedQuery = () => filterQuery().trim().toLowerCase();
  const indexedItems = createMemo(() => {
    const q = normalizedQuery();
    const loc = locale();
    const list = items().map((entity, originalIndex) => ({
      entity,
      originalIndex,
    }));
    if (!q) {
      return list;
    }
    return list.filter(
      ({ entity }) =>
        getDefinitionName(entity.definition, loc).toLowerCase().includes(q) ||
        String(entity.definition.id).includes(q),
    );
  });

  const addWithConfirm = (
    definition: EntityDefinition,
    position: "start" | "end" = "end",
  ): boolean => {
    const target = props.target;
    if (target.kind === "characterEntities" && props.characterContext) {
      if (definition.type === "equipment") {
        const invalidity = getEquipmentInvalidity(
          definition,
          props.characterContext.definition,
        );
        if (invalidity) {
          openModal(() => (
            <ConfirmModal
              title={t("invalidEntityTitle")}
              message={t(
                invalidity === "weapon"
                  ? "invalidWeaponMessage"
                  : "invalidTalentMessage",
                { name: getDefinitionName(definition, locale()) },
              )}
              confirmLabel={t("gotIt")}
              hideCancel
            />
          ));
          return false;
        }
      }
      const dupIndex = findDuplicateDefinitionIndex(items(), definition.id);
      if (dupIndex !== -1) {
        openModal(() => (
          <ConfirmModal
            title={t("duplicateEntityTitle")}
            message={t("duplicateCharacterEntityMessage", {
              name: getDefinitionName(definition, locale()),
            })}
            confirmLabel={t("confirmOverride")}
            onConfirm={() =>
              updateState((draft) => {
                const live = getCharacter(draft, target.characterId);
                if (!live) {
                  return false;
                }
                const liveDup = findDuplicateDefinitionIndex(
                  live.entities,
                  definition.id,
                );
                if (liveDup !== -1) {
                  removeEntity(draft, target, liveDup);
                }
                addEntity(draft, target, definition);
              })
            }
          />
        ));
        return true;
      }
      const conflict = findExistingCategoryConflict(items(), definition);
      if (conflict) {
        const existing = items()[conflict.index];
        const category = t(`equipCategory.${conflict.category}`);
        openModal(() => (
          <ConfirmModal
            title={t("existingCategoryTitle", { category })}
            message={t("replaceCategoryMessage", {
              category,
              existing: existing
                ? getDefinitionName(existing.definition, locale())
                : "",
              incoming: getDefinitionName(definition, locale()),
            })}
            confirmLabel={t("confirmReplace")}
            onConfirm={() =>
              updateState((draft) => {
                const live = getCharacter(draft, target.characterId);
                if (!live) {
                  return false;
                }
                const liveConflict = findExistingCategoryConflict(
                  live.entities,
                  definition,
                );
                if (liveConflict) {
                  removeEntity(draft, target, liveConflict.index);
                }
                addEntity(draft, target, definition);
              })
            }
          />
        ));
        return true;
      }
    }

    if (target.kind === "area" && target.area !== "supports") {
      const dupIndex = findDuplicateDefinitionIndex(items(), definition.id);
      if (dupIndex !== -1) {
        openModal(() => (
          <ConfirmModal
            title={t("duplicateEntityTitle")}
            message={t("duplicateAreaEntityMessage", {
              name: getDefinitionName(definition, locale()),
            })}
            confirmLabel={t("confirmOverride")}
            onConfirm={() =>
              updateState((draft) => {
                const liveList = getEntityList(draft, target);
                if (!liveList) {
                  return false;
                }
                const liveDup = findDuplicateDefinitionIndex(
                  liveList,
                  definition.id,
                );
                if (liveDup !== -1) {
                  removeEntity(draft, target, liveDup);
                }
                addEntity(draft, target, definition);
              })
            }
          />
        ));
        return true;
      }
    }

    updateState((draft) => {
      addEntity(draft, target, definition, position);
    });
    return true;
  };

  const openPicker = (position: "start" | "end" = "end") => {
    const target = props.target;
    const entityType =
      target.kind === "collection"
        ? "cardEntities"
        : target.kind === "characterEntities"
          ? "characterEntities"
          : target.area === "supports"
            ? "support"
            : target.area === "summons"
              ? "summon"
              : "combatStatus";

    const availableTags =
      target.kind === "collection"
        ? CARD_ENTITY_FILTER_TAGS
        : target.kind === "characterEntities"
          ? CHARACTER_ENTITY_FILTER_TAGS
          : target.area === "supports"
            ? SUPPORT_FILTER_TAGS
            : target.area === "summons"
              ? SUMMON_FILTER_TAGS
              : COMBAT_STATUS_FILTER_TAGS;

    openModal(() => (
      <CatalogPickerModal
        kind="entity"
        entityType={entityType}
        characterContext={props.characterContext}
        multiSelect={
          target.kind === "collection" ||
          (target.kind === "area" && target.area === "supports")
        }
        statusText={
          typeof limit() === "number" ? `${items().length} / ${limit()}` : undefined
        }
        isAtLimit={atLimit()}
        showTypeFilter={target.kind !== "area"}
        showTagFilter
        availableTags={availableTags}
        onSelect={(def) => addWithConfirm(def, position)}
      />
    ));
  };

  const equipFromHand = (entity: EntityState, fromIndex: number) => {
    if (props.target.kind !== "collection") {
      return;
    }
    const who = props.target.who;
    const target = props.target;
    const player = gameState().players[who];
    const chars = player.characters
      .map((c, idx) => ({ c, idx }))
      .filter(
        (entry): entry is { c: CharacterState; idx: number } =>
          Boolean(entry.c) && canEquipToCharacter(entity, entry.c).ok,
      );
    if (chars.length === 0) {
      notify(t("toast.noEligibleCharacter"));
      return;
    }
    const chosen =
      chars.find((entry) => entry.c.id === player.activeCharacterId) ?? chars[0];
    const conflict = findExistingCategoryConflict(
      chosen.c.entities,
      entity.definition,
    );
    const applyEquip = (replaceExisting: boolean) => {
      updateState((draft) => {
        equipEntityToCharacter(
          draft,
          target,
          fromIndex,
          who,
          chosen.idx,
          replaceExisting,
        );
      });
    };
    if (conflict) {
      const existing = chosen.c.entities[conflict.index];
      const category = t(`equipCategory.${conflict.category}`);
      openModal(() => (
        <ConfirmModal
          title={t("existingCategoryTitle", { category })}
          message={t("replaceCategoryMessage", {
            category,
            existing: existing
              ? getDefinitionName(existing.definition, locale())
              : "",
            incoming: getDefinitionName(entity.definition, locale()),
          })}
          confirmLabel={t("confirmReplace")}
          onConfirm={() => applyEquip(true)}
        />
      ));
      return;
    }
    applyEquip(false);
  };

  const titleText = () => {
    if (props.target.kind === "characterEntities") {
      return t("characterEntitiesTitle");
    }
    if (props.target.kind === "collection") {
      return t(
        props.target.area === "pile"
          ? "pileInspectorTitle"
          : "handsInspectorTitle",
        { who: props.target.who },
      );
    }
    return t("areaInspectorTitle", {
      who: props.target.who,
      area: t(props.target.area),
    });
  };

  const collectionMenuItems = (): ActionMenuItem[] => {
    if (props.target.kind !== "collection") {
      return [];
    }
    const who = props.target.who;
    const area = props.target.area;
    const list: ActionMenuItem[] = [];
    if (area === "pile") {
      list.push(
        {
          label: t("shufflePile"),
          disabled: items().length < 2,
          onClick: () =>
            updateState((draft) => {
              draft.players[who].pile = shuffleList(draft.players[who].pile);
            }),
        },
        {
          label: t("syncInitialPile"),
          disabled: gameState().players[who].initialPile.length === 0 && items().length === 0,
          onClick: () => {
            updateState((draft) => {
              syncPileFromInitialPile(draft, who);
            });
            notify(t("toast.syncedInitialPile"));
          },
        },
        {
          label: t("overwriteInitialPileFromPile"),
          disabled: gameState().players[who].initialPile.length === 0 && items().length === 0,
          onClick: () => {
            updateState((draft) => {
              syncInitialPileFromPile(draft, who);
            });
            notify(t("toast.overwroteInitialPile"));
          },
        },
      );
    }
    list.push(
      {
        label: t("deckImportButton"),
        onClick: () => selectSection({ kind: "deckImport", who }),
      },
      {
        label: t("clear"),
        tone: "danger",
        disabled: items().length === 0,
        onClick: () =>
          updateState((draft) => {
            draft.players[who][area] = [];
          }),
      },
    );
    return list;
  };

  const canDraw = () => {
    if (props.target.kind !== "collection") {
      return false;
    }
    const p = gameState().players[props.target.who];
    return p.pile.length > 0 && p.hands.length < gameState().config.maxHandsCount;
  };

  return (
    <div class="space-y-4">
      <Show when={!isCharEntities()}>
        <InspectorHeader
          title={titleText()}
          subtitle={
            typeof limit() === "number"
              ? t("areaCountWithLimit", { count: items().length, max: limit() ?? 0 })
              : t("areaCountNoLimit", { count: items().length })
          }
          actions={
            <Show
              when={isCollection()}
              fallback={
                <Button
                  size="sm"
                  variant="danger"
                  disabled={items().length === 0}
                  onClick={() => {
                    if (props.target.kind === "area") {
                      const who = props.target.who;
                      const area = props.target.area;
                      updateState((draft) => {
                        draft.players[who][area] = [];
                      });
                    }
                  }}
                >
                  {t("clear")}
                </Button>
              }
            >
              <div class="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="accentSoft"
                  disabled={!canDraw()}
                  onClick={() => {
                    if (props.target.kind === "collection") {
                      const who = props.target.who;
                      updateState((draft) => {
                        drawTopCard(draft, who, 1);
                      });
                      notify(t("toast.drewCard", { who }));
                    }
                  }}
                >
                  {isPile() ? t("drawTopCard") : t("drawFromPile")}
                </Button>
                <Button
                  size="sm"
                  disabled={!canDraw()}
                  onClick={() => {
                    if (props.target.kind === "collection") {
                      const who = props.target.who;
                      updateState((draft) => {
                        drawTopCard(draft, who, 5);
                      });
                    }
                  }}
                >
                  {t("drawFive")}
                </Button>
                <DropdownMenu items={collectionMenuItems()} />
              </div>
            </Show>
          }
        />
      </Show>

      <Show when={isCollection() && items().length > 0}>
        <SearchInput
          value={filterQuery()}
          onInput={setFilterQuery}
          placeholder={t("filterCardsPlaceholder")}
        />
      </Show>

      <GroupedSection title={isCharEntities() ? titleText() : undefined}>
        <Show
          when={indexedItems().length > 0}
          fallback={
            <EmptyState
              title={
                normalizedQuery()
                  ? t("noMatches")
                  : t("emptyListLabel")
              }
            />
          }
        >
          <div>
            <For each={indexedItems()}>
              {({ entity, originalIndex }) => {
                const mode =
                  entity.definition.type === "status" ? "icon" : "card";
                const canEquip =
                  isHands() && entity.definition.type === "equipment";
                const rowMenuItems = (): ActionMenuItem[] => [
                  {
                    label: t("detail"),
                    tone: "accent",
                    onClick: () =>
                      openModal(() => (
                        <DetailModal kind="entity" entityId={entity.id} />
                      )),
                  },
                  ...(canEquip
                    ? [
                        {
                          label: t("equipAction"),
                          onClick: () => equipFromHand(entity, originalIndex),
                        },
                      ]
                    : []),
                  ...(isArea()
                    ? [
                        {
                          label: t("moveToOpponent"),
                          disabled: props.disabled,
                          onClick: () => {
                            const source = props.target;
                            if (source.kind === "area") {
                              const opp: PlayerIndex = source.who === 0 ? 1 : 0;
                              const dest = {
                                kind: "area" as const,
                                who: opp,
                                area: source.area,
                              };
                              updateState((draft) => {
                                moveEntity(draft, source, originalIndex, dest);
                              });
                            }
                          },
                        },
                      ]
                    : []),
                  {
                    label: t("moveUpTitle"),
                    icon: <ArrowUpIcon />,
                    dividerBefore: true,
                    disabled: props.disabled || originalIndex === 0,
                    onClick: () => {
                      const target = props.target;
                      updateState((draft) => {
                        moveEntity(
                          draft,
                          target,
                          originalIndex,
                          target,
                          originalIndex - 1,
                        );
                      });
                    },
                  },
                  {
                    label: t("moveDownTitle"),
                    icon: <ArrowDownIcon />,
                    disabled:
                      props.disabled || originalIndex >= items().length - 1,
                    onClick: () => {
                      const target = props.target;
                      updateState((draft) => {
                        moveEntity(
                          draft,
                          target,
                          originalIndex,
                          target,
                          originalIndex + 1,
                        );
                      });
                    },
                  },
                  {
                    label: t("duplicateWithState"),
                    icon: <CopyIcon />,
                    disabled:
                      props.disabled ||
                      atLimit() ||
                      (isCharEntities() &&
                        isConflictEquipmentCategory(
                          getEquipmentCategory(entity.definition),
                        )),
                    onClick: () => {
                      const target = props.target;
                      updateState((draft) => {
                        cloneEntity(draft, target, originalIndex);
                      });
                    },
                  },
                  {
                    label: t("remove"),
                    icon: <TrashIcon />,
                    tone: "danger",
                    dividerBefore: true,
                    disabled: props.disabled,
                    onClick: () => {
                      const target = props.target;
                      updateState((draft) => {
                        removeEntity(draft, target, originalIndex);
                      });
                    },
                  },
                ];
                return (
                  <div class="gi-entity-row px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-[var(--gi-editor-control-bg)]/45 transition">
                    <button
                      type="button"
                      onClick={() =>
                        openModal(() => (
                          <DetailModal kind="entity" entityId={entity.id} />
                        ))
                      }
                      class="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <img
                        src={getImageUrl(entity.definition, mode)}
                        alt=""
                        class={
                          mode === "icon"
                            ? "w-8 h-8 rounded-[7px] object-contain bg-black/15 shrink-0"
                            : "w-8 aspect-[7/10] rounded-[5px] object-cover border border-[var(--gi-editor-border)] shrink-0"
                        }
                      />
                      <div class="min-w-0 flex-1">
                        <div class="text-[13px] font-medium truncate">
                          {getDefinitionName(entity.definition, locale())}
                        </div>
                        <div class="flex items-center flex-wrap gap-1 mt-0.5">
                          <span class="text-[11px] text-[var(--gi-editor-text-secondary)] gi-tabular">
                            #{entity.id}
                          </span>
                          <For each={getEntityVisibleVarBadges(entity)}>
                            {(badge) => <Badge>{badge}</Badge>}
                          </For>
                          <Show when={entity.attachments.length > 0}>
                            <Badge tone="accent">
                              {t("attachmentCount", {
                                count: entity.attachments.length,
                              })}
                            </Badge>
                          </Show>
                        </div>
                      </div>
                    </button>

                    <div class="flex items-center gap-1 shrink-0">
                      <div class="gi-row-hover-actions flex items-center gap-0.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={props.disabled}
                          aria-label={t("remove")}
                          title={t("remove")}
                          onClick={() => {
                            const target = props.target;
                            updateState((draft) => {
                              removeEntity(draft, target, originalIndex);
                            });
                          }}
                        >
                          <TrashIcon class="text-[var(--gi-editor-danger-text)]" />
                        </Button>
                      </div>
                      <DropdownMenu
                        triggerVariant="ghost"
                        triggerClass="gi-row-menu-btn"
                        items={rowMenuItems()}
                      />
                      <ChevronRightIcon class="w-3.5 h-3.5 text-[var(--gi-editor-text-tertiary)] shrink-0 pointer-events-none" />
                    </div>
                  </div>
                );
              }}
            </For>
          </div>
        </Show>

        <Show when={!props.disabled && !atLimit()}>
          <Show
            when={isPile()}
            fallback={
              <AddRowButton
                label={t("appendEntity")}
                onClick={() => openPicker("end")}
              />
            }
          >
            <div class="grid grid-cols-2 divide-x divide-[var(--gi-editor-separator)]">
              <AddRowButton
                label={t("insertPileTop")}
                onClick={() => openPicker("start")}
              />
              <AddRowButton
                label={t("appendEntity")}
                onClick={() => openPicker("end")}
              />
            </div>
          </Show>
        </Show>
      </GroupedSection>

      <Show
        when={
          props.target.kind === "collection" && props.target.area === "pile"
            ? props.target.who
            : undefined
        }
        keyed
      >
        {(who) => {
          const initialPile = () => gameState().players[who].initialPile;
          return (
            <DisclosureSection
              title={t("initialPileTitle")}
              badge={<Badge>{initialPile().length}</Badge>}
            >
              <Show
                when={initialPile().length > 0}
                fallback={<EmptyState title={t("emptyListLabel")} />}
              >
                <For each={initialPile()}>
                  {(def, index) => (
                    <div class="gi-entity-row px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-[var(--gi-editor-control-bg)]/45 transition">
                      <span class="text-[13px] truncate">
                        {getDefinitionName(def, locale())}
                      </span>
                      <div class="gi-row-hover-actions flex items-center shrink-0">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t("remove")}
                          title={t("remove")}
                          onClick={() => {
                            const idx = index();
                            updateState((draft) => {
                              draft.players[who].initialPile.splice(idx, 1);
                            });
                          }}
                        >
                          <TrashIcon class="text-[var(--gi-editor-danger-text)]" />
                        </Button>
                      </div>
                    </div>
                  )}
                </For>
              </Show>
              <AddRowButton
                label={t("appendEntity")}
                onClick={() =>
                  openModal(() => (
                    <CatalogPickerModal
                      kind="entity"
                      entityType="cardEntities"
                      multiSelect
                      availableTags={CARD_ENTITY_FILTER_TAGS}
                      onSelect={(def) => {
                        updateState((draft) => {
                          draft.players[who].initialPile.push(def);
                        });
                      }}
                    />
                  ))
                }
              />
            </DisclosureSection>
          );
        }}
      </Show>
    </div>
  );
}

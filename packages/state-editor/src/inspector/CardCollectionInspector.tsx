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
  EntityState,
} from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import type { Translator } from "../i18n";
import { getImageUrl } from "../state/assets";
import {
  getDefinitionName,
  getEntityVisibleVarBadges,
} from "../state/catalog";
import { CARD_ENTITY_FILTER_TAGS } from "../state/constants";
import { getEntityListLimit } from "../state/lookup";
import {
  addEntity,
  cloneEntity,
  drawTopCard,
  moveEntity,
  removeEntity,
  syncInitialPileFromPile,
  syncPileFromInitialPile,
} from "../state/mutations";
import {
  canEquipToCharacter,
  computeReorderDelta,
  shuffleList,
} from "../state/rules";
import type { CardCollectionArea, PlayerIndex } from "../state/types";
import {
  ActionMenu,
  AddRowButton,
  Button,
  EmptyState,
  SearchInput,
  type ActionMenuItem,
} from "../ui/Controls";
import { EntityRow, type EntityRowAction } from "../ui/EntityRow";
import { ArrowDownIcon, ArrowUpIcon, CopyIcon, TrashIcon } from "../ui/Icons";
import {
  DisclosureSection,
  GroupedSection,
  InspectorHeader,
} from "../ui/Surface";
import { equipHandCardWithConfirm } from "./actions";
import { EntityDetailModal } from "./modals/EntityDetailModal";
import { EntityPickerModal } from "./modals/EntityPickerModal";

function buildCardTags(card: EntityState, t: Translator): string[] {
  const badges = getEntityVisibleVarBadges(card);
  if (card.attachments.length > 0) {
    badges.push(t("attachmentCount", { count: card.attachments.length }));
  }
  return badges;
}

export function CardCollectionInspector(props: {
  who: PlayerIndex;
  area: CardCollectionArea;
}) {
  const { gameState, updateState, openModal, selectSection, locale, notify, t } =
    useStateEditorContext();
  const [filterQuery, setFilterQuery] = createSignal("");
  const player = () => gameState().players[props.who];
  const items = () => player()[props.area];
  const isPile = () => props.area === "pile";
  const maxCount = () =>
    getEntityListLimit(gameState(), {
      kind: "collection",
      who: props.who,
      area: props.area,
    }) ?? 0;
  const atLimit = () => items().length >= maxCount();
  const canDraw = () =>
    player().pile.length > 0 &&
    player().hands.length < gameState().config.maxHandsCount;

  createEffect(
    () => `${props.who}:${props.area}`,
    () => {
      setFilterQuery("");
    },
  );

  const normalizedQuery = () => filterQuery().trim().toLowerCase();
  const isFiltering = () => normalizedQuery().length > 0;

  const indexedItems = createMemo(() => {
    const q = normalizedQuery();
    const loc = locale();
    const list = items().map((card, originalIndex) => ({
      card,
      originalIndex,
    }));
    if (!q) {
      return list;
    }
    return list.filter(({ card }) => {
      const name = getDefinitionName(card.definition, loc).toLowerCase();
      return name.includes(q) || String(card.definition.id).includes(q);
    });
  });

  const openAddCardModal = (position: "start" | "end") => {
    const who = props.who;
    const area = props.area;
    openModal(() => (
      <EntityPickerModal
        multiSelect
        statusText={`${items().length} / ${maxCount()}`}
        isAtLimit={atLimit()}
        type="cardEntities"
        availableTags={CARD_ENTITY_FILTER_TAGS}
        onSelect={(definition) =>
          updateState((draft) => {
            addEntity(
              draft,
              { kind: "collection", who, area },
              definition,
              position,
            );
          })
        }
      />
    ));
  };

  const openAddInitialPileModal = () => {
    const who = props.who;
    openModal(() => (
      <EntityPickerModal
        multiSelect
        type="cardEntities"
        availableTags={CARD_ENTITY_FILTER_TAGS}
        onSelect={(definition) =>
          updateState((draft) => {
            draft.players[who].initialPile.push(definition);
          })
        }
      />
    ));
  };

  const headerMenuItems = createMemo<ActionMenuItem[]>(() => {
    const who = props.who;
    const area = props.area;
    const itemsList: ActionMenuItem[] = [];
    if (isPile()) {
      itemsList.push(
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
          disabled: player().initialPile.length === 0 && items().length === 0,
          onClick: () => {
            updateState((draft) => {
              syncPileFromInitialPile(draft, who);
            });
            notify(t("toast.syncedInitialPile"));
          },
        },
        {
          label: t("overwriteInitialPileFromPile"),
          disabled: player().initialPile.length === 0 && items().length === 0,
          onClick: () => {
            updateState((draft) => {
              syncInitialPileFromPile(draft, who);
            });
            notify(t("toast.overwroteInitialPile"));
          },
        },
      );
    }
    itemsList.push(
      {
        label: t("deckImportButton"),
        onClick: () => selectSection({ kind: "deckImport", who }),
      },
      {
        label: t("clear"),
        tone: "danger",
        dividerBefore: true,
        disabled: items().length === 0,
        onClick: () =>
          updateState((draft) => {
            draft.players[who][area] = [];
          }),
      },
    );
    return itemsList;
  });

  return (
    <div class="space-y-4">
      <InspectorHeader
        title={t(isPile() ? "pileInspectorTitle" : "handsInspectorTitle", {
          who: props.who,
        })}
        subtitle={t(
          isPile() ? "pileInspectorSubtitle" : "handsInspectorSubtitle",
          {
            count: items().length,
            max: maxCount(),
          },
        )}
        actions={
          <div class="flex items-center gap-1">
            <Button
              size="sm"
              variant="accentSoft"
              disabled={!canDraw()}
              onClick={() => {
                const who = props.who;
                updateState((draft) => {
                  drawTopCard(draft, who, 1);
                });
                notify(t("toast.drewCard", { who }));
              }}
            >
              {isPile() ? t("drawTopCard") : t("drawFromPile")}
            </Button>
            <Button
              size="sm"
              disabled={!canDraw()}
              onClick={() => {
                const who = props.who;
                const before = player().hands.length;
                const space = Math.max(
                  0,
                  gameState().config.maxHandsCount - before,
                );
                const count = Math.min(5, player().pile.length, space);
                if (count <= 0) {
                  return;
                }
                updateState((draft) => {
                  drawTopCard(draft, who, 5);
                });
                notify(t("toast.drewCards", { who, count }));
              }}
            >
              {t("drawFiveCards")}
            </Button>
            <ActionMenu items={headerMenuItems()} />
          </div>
        }
      />

      <Show when={items().length >= 6 || isFiltering()}>
        <div class="space-y-1">
          <SearchInput
            value={filterQuery()}
            onInput={setFilterQuery}
            placeholder={t("filterCardsPlaceholder")}
          />
          <Show when={isFiltering()}>
            <div class="text-[11px] text-[var(--gi-editor-text-tertiary)] px-1">
              {t("filterActiveHint")}
            </div>
          </Show>
        </div>
      </Show>

      <GroupedSection>
        <Show when={isPile()}>
          <AddRowButton
            variant="row"
            label={t("appendPileTop")}
            disabled={atLimit()}
            onClick={() => openAddCardModal("start")}
          />
        </Show>

        <Show
          when={indexedItems().length > 0}
          fallback={
            <EmptyState
              title={
                isFiltering()
                  ? t("noMatchingCards")
                  : isPile()
                    ? t("noPileCards")
                    : t("noHandCards")
              }
            />
          }
        >
          <div>
            <For each={indexedItems()} keyed={(entry) => entry.card.id}>
              {(entry) => (
                <CollectionCardRow
                  who={props.who}
                  area={props.area}
                  card={entry().card}
                  index={entry().originalIndex}
                  total={items().length}
                  reorderDisabled={isFiltering()}
                />
              )}
            </For>
          </div>
        </Show>

        <AddRowButton
          variant="row"
          label={isPile() ? t("appendPileBottom") : t("appendHand")}
          disabled={atLimit()}
          onClick={() => openAddCardModal("end")}
        />
      </GroupedSection>

      <Show when={isPile()}>
        <DisclosureSection
          title={t("initialPile")}
          summary={t("countItems", { count: player().initialPile.length })}
        >
          <Show
            when={player().initialPile.length > 0}
            fallback={<EmptyState title={t("emptyPile")} />}
          >
            <div>
              <For each={player().initialPile} keyed={false}>
                {(def, index) => (
                  <EntityRow
                    imageSrc={getImageUrl(def(), "card")}
                    imageMode="card"
                    title={getDefinitionName(def(), locale())}
                    definition={def()}
                    actions={[
                      {
                        label: t("remove"),
                        icon: <TrashIcon class="w-3.5 h-3.5" />,
                        tone: "danger",
                        onClick: () => {
                          const who = props.who;
                          updateState((draft) => {
                            draft.players[who].initialPile.splice(index, 1);
                          });
                        },
                      },
                    ]}
                  />
                )}
              </For>
            </div>
          </Show>
          <AddRowButton
            variant="row"
            label={t("appendPileBottom")}
            onClick={openAddInitialPileModal}
          />
        </DisclosureSection>
      </Show>
    </div>
  );
}

function CollectionCardRow(props: {
  who: PlayerIndex;
  area: CardCollectionArea;
  card: EntityState;
  index: number;
  total: number;
  reorderDisabled?: boolean;
}) {
  const { gameState, updateState, openModal, locale, t } =
    useStateEditorContext();
  const player = () => gameState().players[props.who];
  const isPile = () => props.area === "pile";
  const opponent = (): PlayerIndex => (props.who === 0 ? 1 : 0);

  const equipTargets = createMemo(() => {
    if (isPile() || props.card.definition.type !== "equipment") {
      return [] as CharacterState[];
    }
    return player()
      .characters.filter(
        (character): character is CharacterState => Boolean(character),
      )
      .filter(
        (character) => canEquipToCharacter(props.card, character).ok,
      );
  });

  const atLimit = () =>
    props.total >=
    (getEntityListLimit(gameState(), {
      kind: "collection",
      who: props.who,
      area: props.area,
    }) ?? Number.POSITIVE_INFINITY);

  const atTransferLimit = () => {
    const destArea = isPile() ? "hands" : "pile";
    const destLimit =
      getEntityListLimit(gameState(), {
        kind: "collection",
        who: props.who,
        area: destArea,
      }) ?? Number.POSITIVE_INFINITY;
    return player()[destArea].length >= destLimit;
  };

  const atOpponentLimit = () => {
    const destLimit =
      getEntityListLimit(gameState(), {
        kind: "collection",
        who: opponent(),
        area: props.area,
      }) ?? Number.POSITIVE_INFINITY;
    return gameState().players[opponent()][props.area].length >= destLimit;
  };

  const handleEquip = (characterId: number) =>
    equipHandCardWithConfirm(
      { gameState, updateState, openModal, locale, t },
      props.who,
      props.card,
      props.index,
      characterId,
    );

  const hoverActions = (): EntityRowAction[] => {
    const target = {
      kind: "collection",
      who: props.who,
      area: props.area,
    } as const;
    const index = props.index;
    return [
      {
        label: t("remove"),
        icon: <TrashIcon class="w-3.5 h-3.5" />,
        tone: "danger",
        onClick: () =>
          updateState((draft) => {
            removeEntity(draft, target, index);
          }),
      },
    ];
  };

  const menuActions = (): EntityRowAction[] => {
    const who = props.who;
    const area = props.area;
    const target = { kind: "collection", who, area } as const;
    const index = props.index;
    return [
      {
        label: t("detail"),
        tone: "accent",
        onClick: () => {
          const entityId = props.card.id;
          openModal(() => (
            <EntityDetailModal area={area} entityId={entityId} />
          ));
        },
      },
      {
        label: isPile() ? t("toHandsTitle") : t("toPileTitle"),
        disabled: atTransferLimit(),
        onClick: () => {
          const destArea = isPile() ? "hands" : "pile";
          updateState((draft) => {
            moveEntity(draft, target, index, {
              kind: "collection",
              who,
              area: destArea,
            });
          });
        },
      },
      {
        label: t("duplicateWithState"),
        icon: <CopyIcon class="w-3.5 h-3.5" />,
        disabled: atLimit(),
        onClick: () =>
          updateState((draft) => {
            cloneEntity(draft, target, index);
          }),
      },
      {
        label: t("moveToOpponent"),
        disabled: atOpponentLimit(),
        onClick: () => {
          const oppWho: PlayerIndex = who === 0 ? 1 : 0;
          updateState((draft) => {
            moveEntity(draft, target, index, {
              kind: "collection",
              who: oppWho,
              area,
            });
          });
        },
      },
      {
        label: t("moveUpTitle"),
        icon: <ArrowUpIcon class="w-3.5 h-3.5" />,
        disabled: props.reorderDisabled || index === 0,
        onClick: () =>
          updateState((draft) => {
            moveEntity(draft, target, index, target, index - 1);
          }),
      },
      {
        label: t("moveDownTitle"),
        icon: <ArrowDownIcon class="w-3.5 h-3.5" />,
        disabled: props.reorderDisabled || index >= props.total - 1,
        onClick: () =>
          updateState((draft) => {
            moveEntity(draft, target, index, target, index + 1);
          }),
      },
    ];
  };

  const footerActions = createMemo<EntityRowAction[]>(() => {
    if (isPile()) {
      return [];
    }
    const currentLocale = locale();
    const who = props.who;
    const cardIndex = props.index;
    const supportActions: EntityRowAction[] =
      props.card.definition.type === "support"
        ? [
            {
              label: t("moveToSupports"),
              disabled:
                player().supports.length >=
                gameState().config.maxSupportsCount,
              onClick: () =>
                updateState((draft) => {
                  moveEntity(
                    draft,
                    { kind: "collection", who, area: "hands" },
                    cardIndex,
                    { kind: "area", who, area: "supports" },
                  );
                }),
            },
          ]
        : [];
    const equipActions: EntityRowAction[] = equipTargets().map((character) => ({
      label: t("equipTo", {
        name: getDefinitionName(character.definition, currentLocale),
      }),
      onClick: () => handleEquip(character.id),
    }));
    return [...supportActions, ...equipActions];
  });

  const listTarget = () =>
    ({ kind: "collection", who: props.who, area: props.area }) as const;

  const openDetailModal = () => {
    const area = props.area;
    const entityId = props.card.id;
    openModal(() => <EntityDetailModal area={area} entityId={entityId} />);
  };

  return (
    <EntityRow
      imageSrc={getImageUrl(props.card.definition, "card")}
      imageMode="card"
      title={getDefinitionName(props.card.definition, locale())}
      runtimeId={props.card.id}
      definition={props.card.definition}
      tags={buildCardTags(props.card, t)}
      onInspect={openDetailModal}
      dragItem={
        props.reorderDisabled
          ? undefined
          : {
              kind: "entity",
              target: listTarget(),
              index: props.index,
              entityId: props.card.id,
            }
      }
      canAcceptReorder={(item) =>
        !props.reorderDisabled &&
        item.kind === "entity" &&
        item.target.kind === "collection" &&
        item.target.who === props.who &&
        item.target.area === props.area &&
        item.index !== props.index
      }
      onReorderDrop={(item, position) => {
        if (item.kind !== "entity") {
          return;
        }
        const delta = computeReorderDelta(item.index, props.index, position);
        if (delta !== 0) {
          const target = listTarget();
          const toIndex = item.index + delta;
          updateState((draft) => {
            moveEntity(draft, target, item.index, target, toIndex);
          });
        }
      }}
      actions={hoverActions()}
      menuActions={menuActions()}
      footerActions={footerActions()}
    />
  );
}

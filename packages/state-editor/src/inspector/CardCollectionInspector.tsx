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
import type { CharacterState, EntityState } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import type { Translator } from "../i18n";
import { getImageUrl } from "../state/assets";
import {
  getDefinitionName,
  getEntityVisibleVarBadges,
} from "../state/catalog";
import { CARD_ENTITY_FILTER_TAGS } from "../state/constants";
import { getEntityListLimit, getPlayer } from "../state/lookup";
import { canEquipToCharacter, computeReorderDelta } from "../state/rules";
import type { CardCollectionArea, PlayerIndex } from "../state/types";
import { AddRowButton, Button, EmptyState, SearchInput } from "../ui/Controls";
import { EntityRow, type EntityRowAction } from "../ui/EntityRow";
import { ArrowDownIcon, ArrowUpIcon, CopyIcon } from "../ui/Icons";
import { GroupedSection, InspectorHeader } from "../ui/Surface";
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
  const { gameState, dispatch, openModal, locale, notify, t } =
    useStateEditorContext();
  const [filterQuery, setFilterQuery] = createSignal("");
  const player = () => getPlayer(gameState(), props.who);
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
          dispatch({
            type: "addEntity",
            target: { kind: "collection", who, area },
            definition,
            position,
          })
        }
      />
    ));
  };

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
          <div class="flex flex-wrap items-center justify-end gap-1.5">
            <Button
              size="sm"
              variant="accentSoft"
              disabled={!canDraw()}
              onClick={() => {
                dispatch({ type: "drawTopCard", who: props.who, count: 1 });
                notify(t("toast.drewCard", { who: props.who }), {
                  undoable: true,
                });
              }}
            >
              {isPile() ? t("drawTopCard") : t("drawFromPile")}
            </Button>
            <Show when={isPile()}>
              <Button
                size="sm"
                variant="accentSoft"
                disabled={items().length < 2}
                onClick={() =>
                  dispatch({
                    type: "shufflePile",
                    who: props.who,
                    seed: Math.floor(Math.random() * 0x100000000),
                  })
                }
              >
                {t("shufflePile")}
              </Button>
            </Show>
            <Button
              size="sm"
              variant="danger"
              disabled={items().length === 0}
              onClick={() =>
                dispatch({
                  type: "clearEntities",
                  target: { kind: "collection", who: props.who, area: props.area },
                })
              }
            >
              {t("clear")}
            </Button>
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
  const { gameState, dispatch, openModal, locale, t } =
    useStateEditorContext();
  const player = () => getPlayer(gameState(), props.who);
  const isPile = () => props.area === "pile";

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

  const handleEquip = (characterId: number) =>
    equipHandCardWithConfirm(
      { gameState, dispatch, openModal, locale, t },
      props.who,
      props.card,
      props.index,
      characterId,
    );

  const actions = (): EntityRowAction[] => {
    const who = props.who;
    const area = props.area;
    const target = { kind: "collection", who, area } as const;
    const index = props.index;
    return [
      {
        label: t("moveUp"),
        icon: <ArrowUpIcon class="w-3.5 h-3.5" />,
        title: t("moveUpTitle"),
        disabled: props.reorderDisabled || index === 0,
        onClick: () =>
          dispatch({
            type: "moveEntity",
            target,
            index,
            delta: -1,
          }),
      },
      {
        label: t("moveDown"),
        icon: <ArrowDownIcon class="w-3.5 h-3.5" />,
        title: t("moveDownTitle"),
        disabled: props.reorderDisabled || index >= props.total - 1,
        onClick: () =>
          dispatch({
            type: "moveEntity",
            target,
            index,
            delta: 1,
          }),
      },
      {
        label: t("duplicateCard"),
        icon: <CopyIcon class="w-3.5 h-3.5" />,
        title: t("duplicateCard"),
        disabled: atLimit(),
        onClick: () =>
          dispatch({
            type: "addEntity",
            target,
            definition: props.card.definition,
          }),
      },
      {
        label: isPile() ? t("toHands") : t("toPile"),
        title: isPile() ? t("toHandsTitle") : t("toPileTitle"),
        disabled: atTransferLimit(),
        onClick: () =>
          dispatch({
            type: "transferEntity",
            from: target,
            to: { kind: "collection", who, area: isPile() ? "hands" : "pile" },
            index,
          }),
      },
      {
        label: t("detail"),
        tone: "accent",
        onClick: () =>
          openModal(() => (
            <EntityDetailModal
              who={who}
              area={area}
              entityId={props.card.id}
            />
          )),
      },
      {
        label: t("remove"),
        tone: "danger",
        onClick: () =>
          dispatch({
            type: "removeEntity",
            target,
            index,
          }),
      },
    ];
  };

  const footerActions = createMemo<EntityRowAction[]>(() => {
    if (isPile()) {
      return [];
    }
    const currentLocale = locale();
    const supportActions: EntityRowAction[] =
      props.card.definition.type === "support"
        ? [
            {
              label: t("moveToSupports"),
              disabled:
                player().supports.length >=
                gameState().config.maxSupportsCount,
              onClick: () =>
                dispatch({
                  type: "transferEntity",
                  from: { kind: "collection", who: props.who, area: "hands" },
                  to: { kind: "area", who: props.who, area: "supports" },
                  index: props.index,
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
    const who = props.who;
    const area = props.area;
    openModal(() => (
      <EntityDetailModal who={who} area={area} entityId={props.card.id} />
    ));
  };

  return (
    <EntityRow
      imageSrc={getImageUrl(props.card.definition, "card")}
      imageMode="card"
      title={getDefinitionName(props.card.definition, locale())}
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
          dispatch({
            type: "moveEntity",
            target: listTarget(),
            index: item.index,
            delta,
          });
        }
      }}
      actions={actions()}
      footerActions={footerActions()}
    />
  );
}

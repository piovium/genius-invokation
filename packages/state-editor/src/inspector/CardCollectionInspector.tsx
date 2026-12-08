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

import { For, Show, createMemo } from "solid-js";
import type { CharacterState, EntityState } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import type { Translator } from "../i18n";
import { getImageUrl } from "../state/assets";
import {
  getDefinitionName,
  getEntityItemDescription,
  getEntityVisibleVarBadges,
} from "../state/catalog";
import { CARD_ENTITY_FILTER_TAGS } from "../state/constants";
import { getCharacter, getPlayer } from "../state/lookup";
import {
  canEquipToCharacter,
  findExistingCategoryConflict,
} from "../state/rules";
import type { CardCollectionArea, PlayerIndex } from "../state/types";
import { AddRowButton, Button, EmptyState } from "../ui/Controls";
import { EntityRow, type EntityRowAction } from "../ui/EntityRow";
import { ConfirmModal } from "../ui/Modal";
import { GroupedSection, InspectorHeader } from "../ui/Surface";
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
  const { gameState, dispatch, openModal, t } = useStateEditorContext();
  const player = () => getPlayer(gameState(), props.who);
  const items = () => player()[props.area];
  const isPile = () => props.area === "pile";
  const maxCount = () =>
    isPile()
      ? gameState().config.maxPileCount
      : gameState().config.maxHandsCount;
  const atLimit = () => items().length >= maxCount();

  const openAddCardModal = (position: "start" | "end") => {
    const who = props.who;
    const area = props.area;
    openModal(() => (
      <EntityPickerModal
        autoClose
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
          <Show when={isPile()}>
            <Button
              size="sm"
              variant="accentSoft"
              disabled={items().length < 2}
              onClick={() => dispatch({ type: "shufflePile", who: props.who })}
            >
              {t("shufflePile")}
            </Button>
          </Show>
        }
      />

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
          when={items().length > 0}
          fallback={
            <EmptyState title={isPile() ? t("noPileCards") : t("noHandCards")} />
          }
        >
          <div>
            <For each={items()}>
              {(card, index) => (
                <CollectionCardRow
                  who={props.who}
                  area={props.area}
                  card={card}
                  index={index()}
                  total={items().length}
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

  const handleEquip = (characterId: number) => {
    const who = props.who;
    const cardIndex = props.index;
    const currentLocale = locale();
    const destination = getCharacter(gameState(), characterId);
    if (!destination) {
      return;
    }
    const conflict = findExistingCategoryConflict(
      destination.entities,
      props.card.definition,
    );
    if (conflict) {
      const existing = destination.entities[conflict.index];
      openModal(() => (
        <ConfirmModal
          title={t("overwriteEquipTitle")}
          message={t("overwriteEquipMessage", {
            name: existing
              ? getDefinitionName(existing.definition, currentLocale)
              : "",
          })}
          confirmText={t("confirmOverride")}
          onConfirm={() =>
            dispatch({
              type: "equipHandCardToCharacter",
              who,
              cardIndex,
              characterId,
              replaceExisting: true,
            })
          }
        />
      ));
      return;
    }
    dispatch({
      type: "equipHandCardToCharacter",
      who,
      cardIndex,
      characterId,
      replaceExisting: false,
    });
  };

  const actions = (): EntityRowAction[] => {
    const who = props.who;
    const area = props.area;
    const target = { kind: "collection", who, area } as const;
    const index = props.index;
    return [
      {
        label: t("moveUp"),
        title: t("moveUpTitle"),
        disabled: index === 0,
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
        title: t("moveDownTitle"),
        disabled: index >= props.total - 1,
        onClick: () =>
          dispatch({
            type: "moveEntity",
            target,
            index,
            delta: 1,
          }),
      },
      {
        label: isPile() ? t("toHands") : t("toPile"),
        title: isPile() ? t("toHandsTitle") : t("toPileTitle"),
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

  return (
    <EntityRow
      variant="row"
      imageSrc={getImageUrl(props.card.definition, "card")}
      imageMode="card"
      title={getDefinitionName(props.card.definition, locale())}
      subtitle={getEntityItemDescription(props.card, t)}
      definition={props.card.definition}
      tags={buildCardTags(props.card, t)}
      actions={actions()}
      footerActions={footerActions()}
    />
  );
}

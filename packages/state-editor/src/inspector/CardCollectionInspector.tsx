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
  addCardToCollection,
  equipHandCardToCharacter,
  moveCardInCollection,
  moveHandCardToSupports,
  removeCardFromCollection,
  shufflePile,
  transferCard,
} from "../state/mutations";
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
  const { gameState, updateState, openModal, t } = useStateEditorContext();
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
        onSelect={(definition) => {
          updateState((draft) =>
            addCardToCollection(draft, who, area, definition, position),
          );
        }}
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
              onClick={() => {
                const who = props.who;
                updateState((draft) => shufflePile(draft, who));
              }}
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
  const { gameState, updateState, openModal, locale, t } =
    useStateEditorContext();
  const player = () => getPlayer(gameState(), props.who);
  const isPile = () => props.area === "pile";

  const equipTargets = createMemo(() => {
    if (isPile() || props.card.definition.type !== "equipment") {
      return [] as CharacterState[];
    }
    const currentLocale = locale();
    return player()
      .characters.filter(
        (character): character is CharacterState => Boolean(character),
      )
      .filter(
        (character) =>
          canEquipToCharacter(props.card, character, currentLocale).canEquip,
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
          onConfirm={() => {
            updateState((draft) =>
              equipHandCardToCharacter(
                draft,
                who,
                cardIndex,
                characterId,
                true,
              ),
            );
          }}
        />
      ));
      return;
    }
    updateState((draft) =>
      equipHandCardToCharacter(draft, who, cardIndex, characterId, false),
    );
  };

  const actions = (): EntityRowAction[] => {
    const who = props.who;
    const area = props.area;
    const index = props.index;
    return [
      {
        label: t("moveUp"),
        title: t("moveUpTitle"),
        disabled: index === 0,
        onClick: () =>
          updateState((draft) =>
            moveCardInCollection(draft, who, area, index, -1),
          ),
      },
      {
        label: t("moveDown"),
        title: t("moveDownTitle"),
        disabled: index >= props.total - 1,
        onClick: () =>
          updateState((draft) =>
            moveCardInCollection(draft, who, area, index, 1),
          ),
      },
      {
        label: isPile() ? t("toHands") : t("toPile"),
        title: isPile() ? t("toHandsTitle") : t("toPileTitle"),
        onClick: () => {
          const targetArea = isPile() ? "hands" : "pile";
          updateState((draft) =>
            transferCard(draft, who, area, targetArea, index),
          );
        },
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
          updateState((draft) =>
            removeCardFromCollection(draft, who, area, index),
          ),
      },
    ];
  };

  const footerActions = createMemo<EntityRowAction[]>(() => {
    if (isPile()) {
      return [];
    }
    const currentLocale = locale();
    const list: EntityRowAction[] = [];
    if (props.card.definition.type === "support") {
      list.push({
        label: t("moveToSupports"),
        disabled:
          player().supports.length >= gameState().config.maxSupportsCount,
        onClick: () => {
          const who = props.who;
          const index = props.index;
          updateState((draft) => moveHandCardToSupports(draft, who, index));
        },
      });
    }
    for (const character of equipTargets()) {
      list.push({
        label: t("equipTo", {
          name: getDefinitionName(character.definition, currentLocale),
        }),
        onClick: () => handleEquip(character.id),
      });
    }
    return list;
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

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

import { For, Show } from "solid-js";
import type { CharacterState } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import { getImageUrl } from "../state/assets";
import {
  getDefinitionName,
  getEntityVisibleVarBadges,
} from "../state/catalog";
import { CHARACTER_ENTITY_FILTER_TAGS } from "../state/constants";
import { getCharacter } from "../state/lookup";
import { cloneEntity, moveEntity, removeEntity } from "../state/mutations";
import {
  computeReorderDelta,
  getEquipmentCategory,
  isConflictEquipmentCategory,
} from "../state/rules";
import { AddRowButton, EmptyState } from "../ui/Controls";
import { EntityRow } from "../ui/EntityRow";
import { ArrowDownIcon, ArrowUpIcon, CopyIcon, TrashIcon } from "../ui/Icons";
import { GroupedSection } from "../ui/Surface";
import { addEntityWithConfirm } from "./actions";
import { EntityDetailModal } from "./modals/EntityDetailModal";
import { EntityPickerModal } from "./modals/EntityPickerModal";

export function CharacterEntitiesSection(props: {
  character: CharacterState;
  defeated: boolean;
}) {
  const { gameState, updateState, openModal, locale, t } =
    useStateEditorContext();

  const openAddEntityModal = () => {
    const chId = props.character.id;
    openModal(() => (
      <EntityPickerModal
        type="characterEntities"
        characterContext={props.character}
        showTypeFilter
        showTagFilter
        availableTags={CHARACTER_ENTITY_FILTER_TAGS}
        maxResults={60}
        onSelect={(definition) =>
          addEntityWithConfirm(
            { gameState, updateState, openModal, locale, t },
            { kind: "characterEntities", characterId: chId },
            definition,
          )
        }
      />
    ));
  };

  return (
    <GroupedSection title={t("characterEntitiesTitle")}>
      <Show
        when={props.character.entities.length > 0}
        fallback={<EmptyState title={t("noCharacterEntities")} />}
      >
        <div>
          <For each={props.character.entities} keyed={(entity) => entity.id}>
            {(entity, index) => {
              const mode = () =>
                entity().definition.type === "status" ? "icon" : "card";
              const target = () =>
                ({
                  kind: "characterEntities",
                  characterId: props.character.id,
                }) as const;
              return (
                <EntityRow
                  imageSrc={getImageUrl(entity().definition, mode())}
                  imageMode={mode()}
                  title={getDefinitionName(entity().definition, locale())}
                  runtimeId={entity().id}
                  definition={entity().definition}
                  tags={getEntityVisibleVarBadges(entity())}
                  onInspect={() => {
                    const entityId = entity().id;
                    openModal(() => (
                      <EntityDetailModal
                        area="characterEntities"
                        entityId={entityId}
                      />
                    ));
                  }}
                  dragItem={
                    props.defeated
                      ? undefined
                      : {
                          kind: "entity",
                          target: target(),
                          index: index(),
                          entityId: entity().id,
                        }
                  }
                  canAcceptReorder={(item) =>
                    !props.defeated &&
                    item.kind === "entity" &&
                    item.target.kind === "characterEntities" &&
                    item.target.characterId === props.character.id &&
                    item.index !== index()
                  }
                  onReorderDrop={(item, position) => {
                    if (item.kind !== "entity") {
                      return;
                    }
                    const delta = computeReorderDelta(
                      item.index,
                      index(),
                      position,
                    );
                    if (delta !== 0) {
                      const listTarget = target();
                      const toIndex = item.index + delta;
                      updateState((draft) => {
                        moveEntity(
                          draft,
                          listTarget,
                          item.index,
                          listTarget,
                          toIndex,
                        );
                      });
                    }
                  }}
                  actions={[
                    {
                      label: t("remove"),
                      icon: <TrashIcon class="w-3.5 h-3.5" />,
                      tone: "danger",
                      disabled: props.defeated,
                      onClick: () => {
                        const listTarget = target();
                        const fromIndex = index();
                        updateState((draft) => {
                          removeEntity(draft, listTarget, fromIndex);
                        });
                      },
                    },
                  ]}
                  menuActions={[
                    {
                      label: t("detail"),
                      tone: "accent",
                      onClick: () => {
                        const entityId = entity().id;
                        openModal(() => (
                          <EntityDetailModal
                            area="characterEntities"
                            entityId={entityId}
                          />
                        ));
                      },
                    },
                    {
                      label: t("duplicateWithState"),
                      icon: <CopyIcon class="w-3.5 h-3.5" />,
                      disabled:
                        props.defeated ||
                        isConflictEquipmentCategory(
                          getEquipmentCategory(entity().definition),
                        ),
                      onClick: () => {
                        const listTarget = target();
                        const fromIndex = index();
                        updateState((draft) => {
                          const targetChar = getCharacter(
                            draft,
                            listTarget.characterId,
                          );
                          const currentEntity = targetChar?.entities[fromIndex];
                          if (
                            !currentEntity ||
                            isConflictEquipmentCategory(
                              getEquipmentCategory(currentEntity.definition),
                            )
                          ) {
                            return false;
                          }
                          cloneEntity(draft, listTarget, fromIndex);
                        });
                      },
                    },
                    {
                      label: t("moveUpTitle"),
                      icon: <ArrowUpIcon class="w-3.5 h-3.5" />,
                      disabled: props.defeated || index() === 0,
                      onClick: () => {
                        const listTarget = target();
                        const fromIndex = index();
                        updateState((draft) => {
                          moveEntity(
                            draft,
                            listTarget,
                            fromIndex,
                            listTarget,
                            fromIndex - 1,
                          );
                        });
                      },
                    },
                    {
                      label: t("moveDownTitle"),
                      icon: <ArrowDownIcon class="w-3.5 h-3.5" />,
                      disabled:
                        props.defeated ||
                        index() >= props.character.entities.length - 1,
                      onClick: () => {
                        const listTarget = target();
                        const fromIndex = index();
                        updateState((draft) => {
                          moveEntity(
                            draft,
                            listTarget,
                            fromIndex,
                            listTarget,
                            fromIndex + 1,
                          );
                        });
                      },
                    },
                  ]}
                />
              );
            }}
          </For>
        </div>
      </Show>

      <AddRowButton
        variant="row"
        label={t("appendEntity")}
        disabled={props.defeated}
        onClick={openAddEntityModal}
      />
    </GroupedSection>
  );
}

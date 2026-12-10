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

import { For, Show, type Accessor } from "solid-js";
import type { EntityDefinition, EntityState, EntityTag } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import { getImageUrl } from "../state/assets";
import {
  getDefinitionName,
  getEntityVisibleVarBadges,
} from "../state/catalog";
import {
  COMBAT_STATUS_FILTER_TAGS,
  SUPPORT_FILTER_TAGS,
  SUMMON_FILTER_TAGS,
} from "../state/constants";
import { createEntityState } from "../state/factory";
import { getEntityListLimit } from "../state/lookup";
import {
  addEntity,
  allocateNextId,
  cloneEntity,
  moveEntity,
  removeEntity,
} from "../state/mutations";
import {
  computeReorderDelta,
  findDuplicateDefinitionIndex,
} from "../state/rules";
import type { PlayerEntityArea, PlayerIndex } from "../state/types";
import { AddRowButton, Button, EmptyState } from "../ui/Controls";
import { EntityRow, type EntityRowAction } from "../ui/EntityRow";
import { ArrowDownIcon, ArrowUpIcon, CopyIcon, TrashIcon } from "../ui/Icons";
import { ConfirmModal } from "../ui/Modal";
import { GroupedSection, InspectorHeader } from "../ui/Surface";
import { EntityDetailModal } from "./modals/EntityDetailModal";
import { EntityPickerModal } from "./modals/EntityPickerModal";

const AREA_META = {
  supports: {
    titleKey: "supports",
    mode: "zone",
    entityType: "support",
    tags: SUPPORT_FILTER_TAGS,
  },
  summons: {
    titleKey: "summons",
    mode: "zone",
    entityType: "summon",
    tags: SUMMON_FILTER_TAGS,
  },
  combatStatuses: {
    titleKey: "combatStatuses",
    mode: "icon",
    entityType: "combatStatus",
    tags: COMBAT_STATUS_FILTER_TAGS,
  },
} as const satisfies Record<
  PlayerEntityArea,
  {
    readonly titleKey: "supports" | "summons" | "combatStatuses";
    readonly mode: "zone" | "icon";
    readonly entityType: "support" | "summon" | "combatStatus";
    readonly tags: readonly EntityTag[];
  }
>;

export function EntityAreaInspector(props: {
  who: PlayerIndex;
  area: PlayerEntityArea;
}) {
  const { gameState, updateState, openModal, locale, t } =
    useStateEditorContext();
  const meta = () => AREA_META[props.area];
  const areaTitle = () => t(meta().titleKey);
  const player = () => gameState().players[props.who];
  const items = () => player()[props.area];

  const limit = () =>
    getEntityListLimit(gameState(), {
      kind: "area",
      who: props.who,
      area: props.area,
    });

  const atLimit = () => {
    const max = limit();
    return typeof max === "number" && items().length >= max;
  };

  const handleSelectDefinition = (
    definition: EntityDefinition,
    closePicker: () => void,
  ) => {
    const who = props.who;
    const area = props.area;
    const target = { kind: "area", who, area } as const;
    const currentLocale = locale();
    if (area === "supports") {
      updateState((draft) => {
        addEntity(draft, target, definition);
      });
      return;
    }

    const duplicateIndex = findDuplicateDefinitionIndex(items(), definition.id);
    if (duplicateIndex !== -1) {
      openModal(() => (
        <ConfirmModal
          title={t("duplicateEntityTitle")}
          message={t("duplicateAreaEntityMessage", {
            name: getDefinitionName(definition, currentLocale),
          })}
          confirmText={t("confirmOverride")}
          onConfirm={() => {
            updateState((draft) => {
              const liveList = draft.players[who][area];
              const liveIndex = findDuplicateDefinitionIndex(
                liveList,
                definition.id,
              );
              if (liveIndex !== -1) {
                liveList.splice(
                  liveIndex,
                  1,
                  createEntityState(definition, allocateNextId(draft)),
                );
              } else {
                addEntity(draft, target, definition);
              }
            });
            closePicker();
          }}
        />
      ));
      return;
    }

    updateState((draft) => {
      addEntity(draft, target, definition);
    });
    closePicker();
  };

  const openAddModal = () => {
    const isSupports = props.area === "supports";
    openModal(() => {
      let dialogRef!: HTMLDialogElement;
      return (
        <EntityPickerModal
          ref={(el) => {
            dialogRef = el;
          }}
          multiSelect={isSupports}
          statusText={
            typeof limit() === "number"
              ? `${items().length} / ${limit() ?? 0}`
              : undefined
          }
          isAtLimit={atLimit()}
          type={meta().entityType}
          showTypeFilter={false}
          availableTags={meta().tags}
          showTagFilter={meta().tags.length > 0}
          maxResults={200}
          onSelect={(definition) =>
            handleSelectDefinition(definition, () => dialogRef.close())
          }
        />
      );
    });
  };

  return (
    <div class="space-y-4">
      <InspectorHeader
        title={t("areaInspectorTitle", { who: props.who, area: areaTitle() })}
        subtitle={
          typeof limit() === "number"
            ? t("areaCountWithLimit", {
                count: items().length,
                max: limit() ?? 0,
              })
            : t("areaCountNoLimit", { count: items().length })
        }
        actions={
          <Button
            size="sm"
            variant="danger"
            disabled={items().length === 0}
            onClick={() => {
              const who = props.who;
              const area = props.area;
              updateState((draft) => {
                draft.players[who][area] = [];
              });
            }}
          >
            {t("clear")}
          </Button>
        }
      />

      <GroupedSection>
        <Show
          when={items().length > 0}
          fallback={
            <EmptyState title={t("noAreaItems", { area: areaTitle() })} />
          }
        >
          <div>
            <For each={items()} keyed={(entity) => entity.id}>
              {(entity, index) => (
                <AreaEntityRow
                  who={props.who}
                  area={props.area}
                  mode={meta().mode}
                  entity={entity()}
                  index={index}
                  total={items().length}
                  atLimit={atLimit()}
                />
              )}
            </For>
          </div>
        </Show>

        <AddRowButton
          variant="row"
          label={t("appendArea", { area: areaTitle() })}
          disabled={atLimit()}
          onClick={openAddModal}
        />
      </GroupedSection>
    </div>
  );
}

function AreaEntityRow(props: {
  who: PlayerIndex;
  area: PlayerEntityArea;
  mode: "zone" | "icon";
  entity: EntityState;
  index: Accessor<number>;
  total: number;
  atLimit: boolean;
}) {
  const { gameState, updateState, openModal, locale, t } =
    useStateEditorContext();
  const opponent = (): PlayerIndex => (props.who === 0 ? 1 : 0);

  const atOpponentLimit = () => {
    const oppLimit =
      getEntityListLimit(gameState(), {
        kind: "area",
        who: opponent(),
        area: props.area,
      }) ?? Number.POSITIVE_INFINITY;
    return gameState().players[opponent()][props.area].length >= oppLimit;
  };

  const hoverActions = (): EntityRowAction[] => {
    const target = { kind: "area", who: props.who, area: props.area } as const;
    const index = props.index();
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
    const target = { kind: "area", who, area } as const;
    const opponentTarget = {
      kind: "area",
      who: opponent(),
      area,
    } as const;
    const index = props.index();
    const list: EntityRowAction[] = [
      {
        label: t("detail"),
        tone: "accent",
        onClick: () => {
          const entityId = props.entity.id;
          openModal(() => (
            <EntityDetailModal area={area} entityId={entityId} />
          ));
        },
      },
      {
        label: t("moveToOpponent"),
        disabled: atOpponentLimit(),
        onClick: () => {
          const movingEntity = props.entity;
          const oppWho = opponent();
          if (area !== "supports") {
            const oppList = gameState().players[oppWho][area];
            const dupIndex = findDuplicateDefinitionIndex(
              oppList,
              movingEntity.definition.id,
            );
            if (dupIndex !== -1) {
              const currentLocale = locale();
              openModal(() => (
                <ConfirmModal
                  title={t("duplicateEntityTitle")}
                  message={t("duplicateAreaEntityMessage", {
                    name: getDefinitionName(
                      movingEntity.definition,
                      currentLocale,
                    ),
                  })}
                  confirmText={t("confirmOverride")}
                  onConfirm={() => {
                    updateState((draft) => {
                      const liveFromIndex = draft.players[who][area].findIndex(
                        (item) => item.id === movingEntity.id,
                      );
                      if (liveFromIndex === -1) {
                        return false;
                      }
                      const liveOppList = draft.players[oppWho][area];
                      const liveDupIndex = findDuplicateDefinitionIndex(
                        liveOppList,
                        movingEntity.definition.id,
                      );
                      if (liveDupIndex !== -1) {
                        liveOppList.splice(liveDupIndex, 1);
                      }
                      moveEntity(draft, target, liveFromIndex, opponentTarget);
                    });
                  }}
                />
              ));
              return;
            }
          }
          updateState((draft) => {
            moveEntity(draft, target, index, opponentTarget);
          });
        },
      },
      {
        label: t("moveUpTitle"),
        icon: <ArrowUpIcon class="w-3.5 h-3.5" />,
        disabled: index === 0,
        onClick: () =>
          updateState((draft) => {
            moveEntity(draft, target, index, target, index - 1);
          }),
      },
      {
        label: t("moveDownTitle"),
        icon: <ArrowDownIcon class="w-3.5 h-3.5" />,
        disabled: index >= props.total - 1,
        onClick: () =>
          updateState((draft) => {
            moveEntity(draft, target, index, target, index + 1);
          }),
      },
    ];

    if (area === "supports") {
      list.splice(
        1,
        0,
        {
          label: t("duplicateWithState"),
          icon: <CopyIcon class="w-3.5 h-3.5" />,
          disabled: props.atLimit,
          onClick: () =>
            updateState((draft) => {
              cloneEntity(draft, target, index);
            }),
        },
        {
          label: t("returnToHandsTitle"),
          disabled:
            gameState().players[who].hands.length >=
            gameState().config.maxHandsCount,
          onClick: () =>
            updateState((draft) => {
              moveEntity(draft, target, index, {
                kind: "collection",
                who,
                area: "hands",
              });
            }),
        },
      );
    }

    return list;
  };

  const listTarget = () =>
    ({ kind: "area", who: props.who, area: props.area }) as const;

  const openDetailModal = () => {
    const area = props.area;
    const entityId = props.entity.id;
    openModal(() => <EntityDetailModal area={area} entityId={entityId} />);
  };

  return (
    <EntityRow
      imageSrc={getImageUrl(
        props.entity.definition,
        props.mode === "icon" ? "icon" : "card",
      )}
      imageMode={props.mode}
      title={getDefinitionName(props.entity.definition, locale())}
      runtimeId={props.entity.id}
      definition={props.entity.definition}
      tags={getEntityVisibleVarBadges(props.entity)}
      onInspect={openDetailModal}
      dragItem={{
        kind: "entity",
        target: listTarget(),
        index: props.index(),
        entityId: props.entity.id,
      }}
      canAcceptReorder={(item) =>
        item.kind === "entity" &&
        item.target.kind === "area" &&
        item.target.who === props.who &&
        item.target.area === props.area &&
        item.index !== props.index()
      }
      onReorderDrop={(item, position) => {
        if (item.kind !== "entity") {
          return;
        }
        const delta = computeReorderDelta(
          item.index,
          props.index(),
          position,
        );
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
    />
  );
}

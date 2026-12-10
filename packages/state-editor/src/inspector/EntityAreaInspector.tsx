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
import { getEntityListLimit, getPlayer } from "../state/lookup";
import {
  computeReorderDelta,
  findDuplicateDefinitionIndex,
} from "../state/rules";
import type { PlayerEntityArea, PlayerIndex } from "../state/types";
import { AddRowButton, Button, EmptyState } from "../ui/Controls";
import { EntityRow, type EntityRowAction } from "../ui/EntityRow";
import { ArrowDownIcon, ArrowUpIcon, CopyIcon } from "../ui/Icons";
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
  const { gameState, dispatch, openModal, locale, t } =
    useStateEditorContext();
  const meta = () => AREA_META[props.area];
  const areaTitle = () => t(meta().titleKey);
  const player = () => getPlayer(gameState(), props.who);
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
      dispatch({ type: "addEntity", target, definition });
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
            dispatch({
              type: "replaceEntity",
              target,
              index: duplicateIndex,
              definition,
            });
            closePicker();
          }}
        />
      ));
      return;
    }

    dispatch({ type: "addEntity", target, definition });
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
            onClick={() =>
              dispatch({
                type: "clearEntities",
                target: { kind: "area", who: props.who, area: props.area },
              })
            }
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
            <For each={items()}>
              {(entity, index) => (
                <AreaEntityRow
                  who={props.who}
                  area={props.area}
                  mode={meta().mode}
                  entity={entity}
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
  const { gameState, dispatch, openModal, locale, t } = useStateEditorContext();

  const actions = (): EntityRowAction[] => {
    const who = props.who;
    const area = props.area;
    const target = { kind: "area", who, area } as const;
    const index = props.index();
    const list: EntityRowAction[] = [
      {
        label: t("moveUp"),
        icon: <ArrowUpIcon class="w-3.5 h-3.5" />,
        title: t("moveUpTitle"),
        disabled: index === 0,
        onClick: () =>
          dispatch({ type: "moveEntity", target, index, delta: -1 }),
      },
      {
        label: t("moveDown"),
        icon: <ArrowDownIcon class="w-3.5 h-3.5" />,
        title: t("moveDownTitle"),
        disabled: index >= props.total - 1,
        onClick: () =>
          dispatch({ type: "moveEntity", target, index, delta: 1 }),
      },
      {
        label: t("detail"),
        tone: "accent",
        onClick: () =>
          openModal(() => (
            <EntityDetailModal
              who={who}
              area={area}
              entityId={props.entity.id}
            />
          )),
      },
      {
        label: t("remove"),
        tone: "danger",
        onClick: () => dispatch({ type: "removeEntity", target, index }),
      },
    ];

    if (area === "supports") {
      list.splice(
        2,
        0,
        {
          label: t("duplicateCard"),
          icon: <CopyIcon class="w-3.5 h-3.5" />,
          title: t("duplicateCard"),
          disabled: props.atLimit,
          onClick: () =>
            dispatch({
              type: "addEntity",
              target,
              definition: props.entity.definition,
            }),
        },
        {
          label: t("returnToHands"),
          title: t("returnToHandsTitle"),
          disabled:
            getPlayer(gameState(), who).hands.length >=
            gameState().config.maxHandsCount,
          onClick: () =>
            dispatch({
              type: "transferEntity",
              from: target,
              to: { kind: "collection", who, area: "hands" },
              index,
            }),
        },
      );
    }

    return list;
  };

  const listTarget = () =>
    ({ kind: "area", who: props.who, area: props.area }) as const;

  const openDetailModal = () => {
    const who = props.who;
    const area = props.area;
    openModal(() => (
      <EntityDetailModal who={who} area={area} entityId={props.entity.id} />
    ));
  };

  return (
    <EntityRow
      imageSrc={getImageUrl(
        props.entity.definition,
        props.mode === "icon" ? "icon" : "card",
      )}
      imageMode={props.mode}
      title={getDefinitionName(props.entity.definition, locale())}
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
          dispatch({
            type: "moveEntity",
            target: listTarget(),
            index: item.index,
            delta,
          });
        }
      }}
      actions={actions()}
    />
  );
}

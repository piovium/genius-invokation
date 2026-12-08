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
import type { CharacterState } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import { formatCharacterEnergyLabels } from "../i18n";
import { getImageUrl } from "../state/assets";
import { getDefinitionName } from "../state/catalog";
import { getAuraIconIds } from "../state/constants";
import { getCharacterEnergy, isCharacterDefeated } from "../state/lookup";
import type { EditorDragItem, PlayerIndex } from "../state/types";
import { Badge } from "../ui/Controls";

export function CharacterTile(props: {
  who: PlayerIndex;
  index: number;
  character: CharacterState | null;
  isActive: boolean;
  isSelected: boolean;
  onClick: () => void;
  onDoubleClick?: () => void;
  canAcceptDrop?: (item: EditorDragItem) => boolean;
  onDropItem?: (item: EditorDragItem) => void;
}) {
  const { dragItem, setDragItem, locale, t } = useStateEditorContext();
  const [isOver, setIsOver] = createSignal(false);

  createEffect(
    () => dragItem(),
    (active) => {
      if (!active) {
        setIsOver(false);
      }
    },
  );

  const isDraggingSelf = () => {
    const active = dragItem();
    return Boolean(
      active &&
        active.kind === "character" &&
        active.who === props.who &&
        active.index === props.index,
    );
  };

  const canDrop = () => {
    const active = dragItem();
    return Boolean(active && props.canAcceptDrop?.(active));
  };

  const auraIcons = createMemo(() => {
    if (!props.character) {
      return [];
    }
    return getAuraIconIds(props.character.variables.aura);
  });

  const energyInfo = createMemo(() => {
    if (!props.character) {
      return null;
    }
    const info = getCharacterEnergy(props.character);
    return {
      ...info,
      ...formatCharacterEnergyLabels(info, t),
    };
  });

  const defeated = () =>
    props.character ? isCharacterDefeated(props.character) : false;

  const displayedEntities = createMemo(() => {
    const entities = props.character?.entities ?? [];
    if (entities.length <= 5) {
      return { items: entities, overflow: 0 };
    }
    return { items: entities.slice(0, 4), overflow: entities.length - 4 };
  });

  return (
    <div
      role="button"
      tabindex={0}
      aria-pressed={props.isSelected ? "true" : "false"}
      draggable={props.character ? "true" : "false"}
      onClick={() => props.onClick()}
      onDblClick={() => props.onDoubleClick?.()}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) {
          return;
        }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          props.onClick();
        }
      }}
      onDragStart={(event) => {
        if (!props.character) {
          event.preventDefault();
          return;
        }
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", String(props.character.id));
        }
        setDragItem({
          kind: "character",
          who: props.who,
          index: props.index,
        });
      }}
      onDragEnd={() => {
        setDragItem(null);
        setIsOver(false);
      }}
      onDragOver={(event) => {
        if (!canDrop()) {
          return;
        }
        event.preventDefault();
        if (event.dataTransfer) {
          event.dataTransfer.dropEffect = "move";
        }
        setIsOver(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
          return;
        }
        setIsOver(false);
      }}
      onDrop={(event) => {
        setIsOver(false);
        const active = dragItem();
        if (!active || !props.canAcceptDrop?.(active)) {
          return;
        }
        event.preventDefault();
        setDragItem(null);
        props.onDropItem?.(active);
      }}
      class={[
        "gi-char-tile flex flex-col rounded-[12px] border text-left transition-all cursor-pointer min-w-0 overflow-hidden",
        props.isSelected
          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-2 ring-[var(--gi-editor-accent)]"
          : props.isActive
            ? "border-[var(--gi-editor-success)]/55 bg-[var(--gi-editor-surface)] shadow-[var(--gi-editor-shadow)] hover:border-[var(--gi-editor-success)]"
            : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] shadow-[var(--gi-editor-shadow)] hover:border-[var(--gi-editor-border-strong)]",
        isDraggingSelf() ? "gi-dragging" : "",
        isOver() && canDrop() ? "gi-drop-over" : canDrop() ? "gi-drop-valid" : "",
      ]}
    >
      <div class="flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5 mb-1.5 min-w-0">
        <span class="text-[11px] font-semibold text-[var(--gi-editor-text-secondary)] whitespace-nowrap">
          {t("characterSlot", { index: props.index + 1 })}
        </span>
        <Show when={defeated()}>
          <Badge tone="danger">{t("defeated")}</Badge>
        </Show>
        <Show when={!defeated() && props.isActive}>
          <Badge tone="success">{t("active")}</Badge>
        </Show>
      </div>

      <Show
        when={props.character}
        fallback={
          <div class="flex-1 flex items-center justify-center py-6 text-[12px] text-[var(--gi-editor-text-tertiary)]">
            {t("unselected")}
          </div>
        }
      >
        {(resolved) => {
          const character = () => resolved();
          const name = () => getDefinitionName(character().definition, locale());
          return (
            <div class="flex flex-col items-center min-w-0 w-full">
              <div class="gi-char-portrait relative w-full aspect-[7/12] rounded-[8px] overflow-hidden border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)]">
                <img
                  src={getImageUrl(character().definition, "card")}
                  alt={name()}
                  draggable="false"
                  class={[
                    "w-full h-full object-cover object-center block transition-opacity",
                    defeated() ? "grayscale opacity-50" : "",
                  ]}
                  loading="lazy"
                />
                <Show when={auraIcons().length > 0}>
                  <div class="absolute top-1 right-1 flex items-center gap-0.5 rounded-full bg-black/60 backdrop-blur-xs px-1 py-0.5">
                    <For each={auraIcons()}>
                      {(id) => (
                        <img
                          src={getImageUrl({ id }, "icon")}
                          alt=""
                          draggable="false"
                          class="gi-aura-icon rounded-full object-cover object-center block"
                          loading="lazy"
                        />
                      )}
                    </For>
                  </div>
                </Show>
              </div>

              <div class="gi-char-name mt-1.5 w-full text-center text-[12px] font-semibold text-[var(--gi-editor-text)] truncate">
                {name()}
              </div>

              <div class="mt-1 flex flex-wrap items-center justify-center gap-1 gi-tabular">
                <span class="gi-char-stat px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold bg-[var(--gi-editor-hp-soft)] text-[var(--gi-editor-hp-text)] whitespace-nowrap">
                  {t("hpShort")} {character().variables.health}/
                  {character().variables.maxHealth}
                </span>
                <Show when={energyInfo()}>
                  {(energy) => (
                    <span
                      class={[
                        "gi-char-stat px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold whitespace-nowrap",
                        energy().isSpecial
                          ? "bg-[var(--gi-editor-special-soft)] text-[var(--gi-editor-special-text)]"
                          : "bg-[var(--gi-editor-energy-soft)] text-[var(--gi-editor-energy-text)]",
                      ]}
                      title={energy().label}
                    >
                      {energy().isSpecial ? energy().label : t("energyShort")}{" "}
                      {energy().current}/{energy().max}
                    </span>
                  )}
                </Show>
              </div>

              <Show when={character().entities.length > 0}>
                <div class="mt-1.5 flex flex-wrap items-center justify-center gap-1">
                  <For each={displayedEntities().items}>
                    {(entity) => {
                      const entityName = () =>
                        getDefinitionName(entity.definition, locale());
                      return (
                        <img
                          src={getImageUrl(entity.definition, "icon")}
                          alt={entityName()}
                          title={entityName()}
                          draggable="false"
                          class="gi-char-entity-icon rounded-[4px] object-cover object-center border border-[var(--gi-editor-border)] block"
                          loading="lazy"
                        />
                      );
                    }}
                  </For>
                  <Show when={displayedEntities().overflow > 0}>
                    <span class="px-1 h-4 rounded-[4px] bg-[var(--gi-editor-control-bg)] text-[10px] font-medium text-[var(--gi-editor-text-secondary)] flex items-center gi-tabular">
                      +{displayedEntities().overflow}
                    </span>
                  </Show>
                </div>
              </Show>
            </div>
          );
        }}
      </Show>
    </div>
  );
}

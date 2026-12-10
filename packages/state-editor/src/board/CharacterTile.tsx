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
import type { CharacterState } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import { formatCharacterEnergyLabels } from "../i18n";
import { getImageUrl } from "../state/assets";
import { getDefinitionName } from "../state/catalog";
import {
  AURA_META,
  EDITABLE_AURA_SET,
  type EditableAura,
} from "../state/constants";
import { getCharacter, getCharacterEnergy } from "../state/lookup";
import { defeatCharacter, reviveCharacter } from "../state/mutations";
import type { EditorDragItem, PlayerIndex } from "../state/types";
import { Badge, IssueBadge } from "../ui/Controls";
import { createZoneDropHandlers } from "../ui/dnd";

export function CharacterTile(props: {
  who: PlayerIndex;
  index: number;
  character: CharacterState | null;
  isActive: boolean;
  isSelected: boolean;
  issueCount?: number;
  onClick: () => void;
  onDoubleClick?: () => void;
  canAcceptDrop?: (item: EditorDragItem) => boolean;
  onDropItem?: (item: EditorDragItem) => void;
}) {
  const { updateState, dragItem, setDragItem, locale, t } =
    useStateEditorContext();
  const drop = createZoneDropHandlers({
    dragItem,
    setDragItem,
    canAccept: (item) => Boolean(props.canAcceptDrop?.(item)),
    onDrop: (item) => props.onDropItem?.(item),
  });

  const isDraggingSelf = () => {
    const active = dragItem();
    return Boolean(
      active &&
        active.kind === "character" &&
        active.who === props.who &&
        active.index === props.index,
    );
  };

  const auraIcons = createMemo(() => {
    if (!props.character) {
      return [];
    }
    const aura = props.character.variables.aura;
    return EDITABLE_AURA_SET.has(aura)
      ? AURA_META[aura as EditableAura].iconIds
      : [];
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
    props.character ? props.character.variables.alive === 0 : false;

  const hpPercent = () => {
    const ch = props.character;
    if (!ch || ch.variables.alive === 0 || ch.variables.maxHealth <= 0) {
      return 0;
    }
    return Math.min(
      100,
      Math.max(0, (ch.variables.health / ch.variables.maxHealth) * 100),
    );
  };

  const hpBarToneClass = () => {
    const pct = hpPercent();
    if (pct <= 30) {
      return "bg-[var(--gi-editor-danger)]";
    }
    if (pct <= 50) {
      return "bg-[var(--gi-editor-warning)]";
    }
    return "bg-[var(--gi-editor-success)]";
  };

  const tileTitle = () => {
    if (!props.character) {
      return t("board.dblClickPickChar");
    }
    if (defeated() || props.isActive) {
      return undefined;
    }
    return t("board.dblClickSetActive", {
      name: getDefinitionName(props.character.definition, locale()),
    });
  };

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
      title={tileTitle()}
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
      onDragEnd={() => setDragItem(null)}
      onDragOver={drop.onDragOver}
      onDragLeave={drop.onDragLeave}
      onDrop={drop.onDrop}
      class={[
        "gi-char-tile flex flex-col rounded-[12px] border text-left transition-all cursor-pointer min-w-0 overflow-hidden",
        props.isSelected
          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-2 ring-[var(--gi-editor-accent)]"
          : props.isActive
            ? "border-[var(--gi-editor-success)]/55 bg-[var(--gi-editor-surface)] shadow-[var(--gi-editor-shadow)] hover:border-[var(--gi-editor-success)]"
            : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] shadow-[var(--gi-editor-shadow)] hover:border-[var(--gi-editor-border-strong)]",
        isDraggingSelf() ? "gi-dragging" : "",
        drop.dropClass(),
      ]}
    >
      <div class="flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5 mb-1.5 min-w-0">
        <div class="flex items-center gap-1 min-w-0">
          <span class="text-[11px] font-semibold text-[var(--gi-editor-text-secondary)] whitespace-nowrap">
            {t("characterSlot", { index: props.index + 1 })}
          </span>
          <IssueBadge count={props.issueCount} />
        </div>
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

              <div class="mt-1.5 w-full h-[3px] rounded-full bg-[var(--gi-editor-control-bg)] overflow-hidden">
                <div
                  class={[
                    "h-full rounded-full transition-all duration-150",
                    hpBarToneClass(),
                  ]}
                  style={{ width: `${hpPercent()}%` }}
                />
              </div>

              <div class="gi-char-name mt-1 w-full text-center text-[12px] font-semibold text-[var(--gi-editor-text)] truncate">
                {name()}
              </div>

              <div class="mt-1 flex flex-wrap items-center justify-center gap-1 gi-tabular">
                <div class="gi-char-stat inline-flex items-center gap-0.5 px-1 py-0.5 rounded-[5px] text-[10px] font-semibold bg-[var(--gi-editor-hp-soft)] text-[var(--gi-editor-hp-text)] whitespace-nowrap">
                  <Show when={!defeated()}>
                    <button
                      type="button"
                      tabindex={-1}
                      aria-label={t("board.hpDecAria", { name: name() })}
                      disabled={character().variables.health <= 0}
                      onClick={(event) => {
                        event.stopPropagation();
                        const charId = character().id;
                        updateState((draft) => {
                          const target = getCharacter(draft, charId);
                          if (!target) {
                            return;
                          }
                          const nextHp = Math.max(
                            0,
                            target.variables.health - 1,
                          );
                          if (nextHp <= 0) {
                            defeatCharacter(draft, charId);
                          } else {
                            target.variables.health = nextHp;
                          }
                        });
                      }}
                      onDblClick={(event) => event.stopPropagation()}
                      class="gi-char-quick-step"
                    >
                      −
                    </button>
                  </Show>
                  <span class="px-0.5">
                    {t("hpShort")} {character().variables.health}/
                    {character().variables.maxHealth}
                  </span>
                  <button
                    type="button"
                    tabindex={-1}
                    aria-label={t("board.hpIncAria", { name: name() })}
                    onClick={(event) => {
                      event.stopPropagation();
                      const charId = character().id;
                      updateState((draft) => {
                        const target = getCharacter(draft, charId);
                        if (!target) {
                          return;
                        }
                        if (target.variables.alive === 0) {
                          reviveCharacter(draft, charId);
                          return;
                        }
                        target.variables.health += 1;
                      });
                    }}
                    onDblClick={(event) => event.stopPropagation()}
                    class="gi-char-quick-step"
                  >
                    +
                  </button>
                </div>

                <Show when={energyInfo()}>
                  {(energy) => (
                    <div
                      class={[
                        "gi-char-stat inline-flex items-center gap-0.5 px-1 py-0.5 rounded-[5px] text-[10px] font-semibold whitespace-nowrap",
                        energy().isSpecial
                          ? "bg-[var(--gi-editor-special-soft)] text-[var(--gi-editor-special-text)]"
                          : "bg-[var(--gi-editor-energy-soft)] text-[var(--gi-editor-energy-text)]",
                      ]}
                      title={energy().label}
                    >
                      <Show when={!defeated()}>
                        <button
                          type="button"
                          tabindex={-1}
                          aria-label={t("board.energyDecAria", {
                            name: name(),
                          })}
                          disabled={energy().current <= 0}
                          onClick={(event) => {
                            event.stopPropagation();
                            const charId = character().id;
                            const varName = energy().variableName;
                            updateState((draft) => {
                              const target = getCharacter(draft, charId);
                              if (target) {
                                target.variables[varName] = Math.max(
                                  0,
                                  (target.variables[varName] ?? 0) - 1,
                                );
                              }
                            });
                          }}
                          onDblClick={(event) => event.stopPropagation()}
                          class="gi-char-quick-step"
                        >
                          −
                        </button>
                      </Show>
                      <span class="px-0.5">
                        {energy().isSpecial ? energy().label : t("energyShort")}{" "}
                        {energy().current}/{energy().max}
                      </span>
                      <Show when={!defeated()}>
                        <button
                          type="button"
                          tabindex={-1}
                          aria-label={t("board.energyIncAria", {
                            name: name(),
                          })}
                          onClick={(event) => {
                            event.stopPropagation();
                            const charId = character().id;
                            const varName = energy().variableName;
                            updateState((draft) => {
                              const target = getCharacter(draft, charId);
                              if (target) {
                                target.variables[varName] =
                                  (target.variables[varName] ?? 0) + 1;
                              }
                            });
                          }}
                          onDblClick={(event) => event.stopPropagation()}
                          class="gi-char-quick-step"
                        >
                          +
                        </button>
                      </Show>
                    </div>
                  )}
                </Show>
              </div>

              <Show when={character().entities.length > 0}>
                <div class="mt-1.5 flex flex-wrap items-center justify-center gap-1">
                  <For each={displayedEntities().items} keyed={(entity) => entity.id}>
                    {(entity) => {
                      const entityName = () =>
                        getDefinitionName(entity().definition, locale());
                      return (
                        <img
                          src={getImageUrl(entity().definition, "icon")}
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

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
  mirrored?: boolean;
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

  const activeOffsetClass = () => {
    if (!props.isActive || defeated()) {
      return "";
    }
    return props.mirrored ? "gi-char-active-opp" : "gi-char-active-self";
  };

  return (
    <div
      data-selected={props.isSelected ? "true" : "false"}
      draggable={props.character ? "true" : "false"}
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
      onDragEnter={drop.onDragEnter}
      onDragOver={drop.onDragOver}
      onDragLeave={drop.onDragLeave}
      onDrop={drop.onDrop}
      class={[
        "gi-char-tile relative flex flex-col rounded-[12px] border text-left transition-all min-w-0",
        props.isSelected
          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-2 ring-[var(--gi-editor-accent)]"
          : props.isActive && !defeated()
            ? "border-[var(--gi-editor-success)]/65 bg-[var(--gi-editor-surface)] shadow-[var(--gi-editor-active-card-shadow)] hover:border-[var(--gi-editor-success)]"
            : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] shadow-[var(--gi-editor-shadow)] hover:border-[var(--gi-editor-border-strong)]",
        activeOffsetClass(),
        isDraggingSelf() ? "gi-dragging" : "",
        drop.dropClass(),
      ]}
    >
      <div class="flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5 mb-1 min-w-0">
        <div class="flex items-center gap-1 min-w-0">
          <span class="text-[11px] font-semibold text-[var(--gi-editor-text-secondary)] whitespace-nowrap gi-tabular">
            #{props.index + 1}
          </span>
          <IssueBadge count={props.issueCount} />
        </div>
        <Show when={defeated()}>
          <Badge tone="danger">{t("defeated")}</Badge>
        </Show>
        <Show when={!defeated() && props.isActive}>
          <Badge tone="success">{t("board.activeCharacter")}</Badge>
        </Show>
      </div>

      <Show
        when={props.character}
        fallback={
          <button
            type="button"
            aria-pressed={props.isSelected ? "true" : "false"}
            title={tileTitle()}
            onClick={() => props.onClick()}
            onDblClick={() => props.onDoubleClick?.()}
            class="flex-1 flex flex-col items-center justify-center py-6 rounded-[8px] border border-dashed border-[var(--gi-editor-border)] text-[12px] text-[var(--gi-editor-text-tertiary)] hover:border-[var(--gi-editor-border-strong)] hover:text-[var(--gi-editor-text-secondary)] transition cursor-pointer"
          >
            {t("unselected")}
          </button>
        }
      >
        {(character) => {
          const name = () => getDefinitionName(character().definition, locale());
          const adjustHp = (delta: number) => {
            const charId = character().id;
            updateState((draft) => {
              const target = getCharacter(draft, charId);
              if (!target) {
                return false;
              }
              if (target.variables.alive === 0 && delta > 0) {
                return reviveCharacter(draft, charId);
              }
              const nextHp = Math.max(0, target.variables.health + delta);
              if (nextHp <= 0) {
                return defeatCharacter(draft, charId);
              }
              target.variables.health = nextHp;
            });
          };
          const adjustEnergy = (delta: number) => {
            const info = energyInfo();
            if (!info) {
              return;
            }
            const charId = character().id;
            const varName = info.variableName;
            updateState((draft) => {
              const target = getCharacter(draft, charId);
              if (!target) {
                return false;
              }
              target.variables[varName] = Math.max(
                0,
                (target.variables[varName] ?? 0) + delta,
              );
            });
          };

          const showEnergyPips = () => {
            const info = energyInfo();
            return Boolean(
              info &&
                info.max >= 1 &&
                info.max <= 5 &&
                info.current <= info.max,
            );
          };

          return (
            <div class="flex flex-col items-center min-w-0 w-full">
              {/* Portrait + On-Card GI-TCG HUD Overlays */}
              <div class="gi-char-portrait relative w-full aspect-[7/12] rounded-[9px] overflow-hidden border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)]">
                <button
                  type="button"
                  aria-label={name()}
                  aria-pressed={props.isSelected ? "true" : "false"}
                  title={tileTitle()}
                  onClick={() => props.onClick()}
                  onDblClick={() => props.onDoubleClick?.()}
                  class="block w-full h-full cursor-pointer"
                >
                  <img
                    src={getImageUrl(character().definition, "card")}
                    alt={name()}
                    draggable="false"
                    class={[
                      "w-full h-full object-cover object-center block transition-opacity",
                      defeated() ? "grayscale opacity-45" : "",
                    ]}
                    loading="lazy"
                  />
                </button>

                {/* Top-left: GI-TCG Crimson HP Pill */}
                <div class="gi-char-hud-pill gi-char-hp-badge absolute top-1 left-1 z-10 inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm gi-tabular">
                  <Show when={!defeated()}>
                    <button
                      type="button"
                      aria-label={t("board.hpDecAria", { name: name() })}
                      disabled={character().variables.health <= 0}
                      onClick={(event) => {
                        event.stopPropagation();
                        adjustHp(-1);
                      }}
                      onDblClick={(event) => event.stopPropagation()}
                      class="gi-char-quick-step"
                    >
                      −
                    </button>
                  </Show>
                  <span class="px-0.5 leading-none">
                    {character().variables.health}
                    <Show
                      when={
                        !defeated() &&
                        character().variables.health !==
                          character().variables.maxHealth
                      }
                    >
                      <span class="opacity-75 font-medium">
                        /{character().variables.maxHealth}
                      </span>
                    </Show>
                  </span>
                  <button
                    type="button"
                    aria-label={
                      defeated()
                        ? t("board.reviveAria", { name: name() })
                        : t("board.hpIncAria", { name: name() })
                    }
                    onClick={(event) => {
                      event.stopPropagation();
                      adjustHp(1);
                    }}
                    onDblClick={(event) => event.stopPropagation()}
                    class="gi-char-quick-step"
                  >
                    +
                  </button>
                </div>

                {/* Top-center / top-right: Elemental Aura Icons */}
                <Show when={auraIcons().length > 0}>
                  <div class="absolute top-1 left-1/2 -translate-x-1/2 z-10 flex items-center gap-0.5 rounded-full bg-black/65 backdrop-blur-xs px-1 py-0.5 pointer-events-none">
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

                {/* Right-edge: GI-TCG Vertical Energy Pips (or compact pill for >5 max) */}
                <Show
                  when={(() => {
                    const info = energyInfo();
                    return info && info.max > 0 ? info : false;
                  })()}
                >
                  {(info) => (
                      <Show
                        when={showEnergyPips()}
                        fallback={
                          <div
                            class={[
                              "gi-char-hud-pill absolute top-1 right-1 z-10 inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm gi-tabular",
                              info().isSpecial
                                ? "gi-char-energy-badge-special"
                                : "gi-char-energy-badge",
                            ]}
                            title={info().label}
                          >
                            <Show when={!defeated()}>
                              <button
                                type="button"
                                aria-label={t("board.energyDecAria", {
                                  name: name(),
                                })}
                                disabled={info().current <= 0}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  adjustEnergy(-1);
                                }}
                                onDblClick={(event) => event.stopPropagation()}
                                class="gi-char-quick-step"
                              >
                                −
                              </button>
                            </Show>
                            <span class="px-0.5 leading-none">
                              {info().current}/{info().max}
                            </span>
                            <Show when={!defeated()}>
                              <button
                                type="button"
                                aria-label={t("board.energyIncAria", {
                                  name: name(),
                                })}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  adjustEnergy(1);
                                }}
                                onDblClick={(event) => event.stopPropagation()}
                                class="gi-char-quick-step"
                              >
                                +
                              </button>
                            </Show>
                          </div>
                        }
                      >
                        <div
                          class="gi-char-energy-rail absolute top-1.5 right-1 z-10 flex flex-col items-center gap-0.5 rounded-full bg-black/50 backdrop-blur-xs px-0.5 py-1"
                          title={`${info().label} ${info().current}/${info().max}`}
                        >
                          <Show when={!defeated()}>
                            <button
                              type="button"
                              aria-label={t("board.energyIncAria", {
                                name: name(),
                              })}
                              onClick={(event) => {
                                event.stopPropagation();
                                adjustEnergy(1);
                              }}
                              onDblClick={(event) => event.stopPropagation()}
                              class="gi-char-quick-step text-white"
                            >
                              +
                            </button>
                          </Show>
                          <For
                            each={Array.from(
                              { length: info().max },
                              (_, idx) => info().max - idx,
                            )}
                            keyed={(level) => level}
                          >
                            {(level) => {
                              const filled = () => info().current >= level();
                              return (
                                <span
                                  class={[
                                    "gi-char-energy-pip",
                                    filled()
                                      ? info().isSpecial
                                        ? "gi-char-energy-pip-special"
                                        : "gi-char-energy-pip-filled"
                                      : "gi-char-energy-pip-empty",
                                  ]}
                                />
                              );
                            }}
                          </For>
                          <Show when={!defeated()}>
                            <button
                              type="button"
                              aria-label={t("board.energyDecAria", {
                                name: name(),
                              })}
                              disabled={info().current <= 0}
                              onClick={(event) => {
                                event.stopPropagation();
                                adjustEnergy(-1);
                              }}
                              onDblClick={(event) => event.stopPropagation()}
                              class="gi-char-quick-step text-white"
                            >
                              −
                            </button>
                          </Show>
                        </div>
                      </Show>
                  )}
                </Show>

                {/* Defeated Overlay */}
                <Show when={defeated()}>
                  <div class="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35">
                    <span class="rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-white">
                      {t("defeated")}
                    </span>
                  </div>
                </Show>
              </div>

              {/* Slim HP hairline */}
              <div class="mt-1.5 w-full h-[3px] rounded-full bg-[var(--gi-editor-control-bg)] overflow-hidden">
                <div
                  class={[
                    "h-full rounded-full transition-all duration-150",
                    hpBarToneClass(),
                  ]}
                  style={{ width: `${hpPercent()}%` }}
                />
              </div>

              {/* Name trigger */}
              <button
                type="button"
                onClick={() => props.onClick()}
                onDblClick={() => props.onDoubleClick?.()}
                class="gi-char-name mt-1 w-full text-center text-[12px] font-semibold text-[var(--gi-editor-text)] truncate cursor-pointer hover:text-[var(--gi-editor-accent-text)] transition-colors"
              >
                {name()}
              </button>

              {/* Character Statuses & Equipment Icon Strip with usage counters */}
              <Show when={character().entities.length > 0}>
                <div class="mt-1 flex flex-wrap items-center justify-center gap-1">
                  <For each={displayedEntities().items} keyed={(entity) => entity.id}>
                    {(entity) => {
                      const entityName = () =>
                        getDefinitionName(entity().definition, locale());
                      const badgeCount = () => {
                        const varName = entity().definition.visibleVarName;
                        return varName ? entity().variables[varName] : undefined;
                      };
                      return (
                        <div class="relative shrink-0">
                          <img
                            src={getImageUrl(entity().definition, "icon")}
                            alt={entityName()}
                            title={entityName()}
                            draggable="false"
                            class="gi-char-entity-icon rounded-[4px] object-cover object-center border border-[var(--gi-editor-border)] block"
                            loading="lazy"
                          />
                          <Show when={typeof badgeCount() === "number"}>
                            <span class="gi-entity-counter">
                              {badgeCount()}
                            </span>
                          </Show>
                        </div>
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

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
import { DetailModal } from "../inspector/DetailModal";
import { getDefinitionName, getImageUrl } from "../state/catalog";
import {
  AURA_META,
  EDITABLE_AURA_SET,
  type EditableAura,
} from "../state/constants";
import {
  defeatCharacter,
  getCharacter,
  getCharacterEnergy,
  getEntityCounterValue,
  reviveCharacter,
} from "../state/ops";
import type { EditorDragItem, PlayerIndex } from "../state/types";
import { Badge, IssueBadge } from "../ui/Controls";
import {
  applyDragImage,
  createZoneDropHandlers,
  isNoDragTarget,
} from "../ui/dnd";

function createWheelStepper(
  onStep: (delta: -1 | 1) => void,
  threshold = 40,
) {
  let acc = 0;
  let lastTime = 0;
  return (event: WheelEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const now = Date.now();
    if (
      now - lastTime > 250 ||
      (acc !== 0 && Math.sign(event.deltaY) !== Math.sign(acc))
    ) {
      acc = 0;
    }
    lastTime = now;
    acc += event.deltaY;
    if (Math.abs(acc) >= threshold) {
      const dir = acc < 0 ? 1 : -1;
      acc = 0;
      onStep(dir);
    }
  };
}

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
  const { updateState, dragItem, setDragItem, openModal, locale, t } =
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

  const energyInfo = createMemo(() =>
    props.character ? getCharacterEnergy(props.character) : null,
  );
  const energyLevels = createMemo(() => {
    const max = energyInfo()?.max ?? 0;
    return Array.from({ length: max }, (_, idx) => max - idx);
  });

  const isDefeated = () => props.character?.variables.alive === 0;
  const charName = () =>
    props.character
      ? getDefinitionName(props.character.definition, locale())
      : t("emptySlotTitle", { index: props.index + 1 });

  return (
    <Show
      when={props.character}
      fallback={
        <div
          role="button"
          tabindex={0}
          aria-pressed={props.isSelected ? "true" : "false"}
          title={t("board.dblClickPickChar")}
          onClick={() => props.onClick()}
          onDblClick={() => props.onDoubleClick?.()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              props.onClick();
            }
          }}
          onDragEnter={drop.onDragEnter}
          onDragOver={drop.onDragOver}
          onDragLeave={drop.onDragLeave}
          onDrop={drop.onDrop}
          class={[
            "gi-char-tile gi-zone-empty-slot aspect-[7/12] rounded-[12px] flex flex-col items-center justify-center gap-1.5 p-2 cursor-pointer transition relative",
            {
              "ring-2 ring-[var(--gi-editor-accent)] !border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)]":
                props.isSelected,
              "hover:border-[var(--gi-editor-accent)]": !props.isSelected,
            },
            drop.dropClass(),
          ]}
        >
          <Show when={(props.issueCount ?? 0) > 0}>
            <div class="absolute top-1.5 right-1.5">
              <IssueBadge count={props.issueCount ?? 0} />
            </div>
          </Show>
          <span class="w-6 h-6 rounded-full border border-dashed border-[var(--gi-editor-border-strong)] flex items-center justify-center text-[13px] text-[var(--gi-editor-text-tertiary)]">
            +
          </span>
          <span class="text-[11px] font-medium text-[var(--gi-editor-text-secondary)]">
            {t("characterSlotShort", { index: props.index + 1 })}
          </span>
        </div>
      }
    >
      {(char) => {
        const adjustHp = (delta: number, coalesce = false) => {
          if (delta === 0) {
            return;
          }
          const charId = char().id;
          updateState(
            (draft) => {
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
            },
            coalesce ? { coalesceKey: `char:${charId}:hp` } : undefined,
          );
        };

        const adjustEnergy = (delta: number, coalesce = false) => {
          const info = energyInfo();
          if (delta === 0 || !info) {
            return;
          }
          const charId = char().id;
          const varName = info.variableName;
          updateState(
            (draft) => {
              const target = getCharacter(draft, charId);
              if (!target) {
                return false;
              }
              target.variables[varName] = Math.max(
                0,
                (target.variables[varName] ?? 0) + delta,
              );
            },
            coalesce ? { coalesceKey: `char:${charId}:energy` } : undefined,
          );
        };

        const setEnergyLevel = (level: number) => {
          const info = energyInfo();
          if (!info || isDefeated()) {
            return;
          }
          const charId = char().id;
          const varName = info.variableName;
          const next = info.current === level ? level - 1 : level;
          updateState((draft) => {
            const target = getCharacter(draft, charId);
            if (!target) {
              return false;
            }
            target.variables[varName] = Math.max(0, next);
          });
        };

        const onHpWheel = createWheelStepper((delta) => adjustHp(delta, true));
        const onEnergyWheel = createWheelStepper((delta) =>
          adjustEnergy(delta, true),
        );

        return (
          <div
            role="button"
            tabindex={0}
            aria-pressed={props.isSelected ? "true" : "false"}
            aria-label={charName()}
            title={
              !isDefeated() && !props.isActive
                ? t("board.dblClickSetActive", { name: charName() })
                : undefined
            }
            draggable="true"
            onClick={() => props.onClick()}
            onDblClick={() => props.onDoubleClick?.()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                props.onClick();
              }
            }}
            onDragStart={(e) => {
              if (isNoDragTarget(e.target)) {
                e.preventDefault();
                return;
              }
              if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(char().id));
              }
              applyDragImage(e, e.currentTarget);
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
              "gi-char-tile relative flex flex-col cursor-grab active:cursor-grabbing select-none rounded-[12px]",
              props.isActive
                ? props.mirrored
                  ? "gi-char-active-opp"
                  : "gi-char-active-self"
                : "",
              isDraggingSelf() ? "gi-dragging" : "",
              drop.dropClass(),
            ]}
          >
            <Show when={auraIcons().length > 0}>
              <div class="absolute -top-2 left-1/2 -translate-x-1/2 z-20 flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[var(--gi-editor-surface-elevated)]/92 backdrop-blur-md border border-[var(--gi-editor-border-strong)] shadow-sm pointer-events-none">
                <For each={auraIcons()}>
                  {(iconId) => (
                    <img
                      src={getImageUrl({ id: iconId }, "icon")}
                      alt=""
                      draggable="false"
                      class="gi-aura-icon object-contain"
                    />
                  )}
                </For>
              </div>
            </Show>

            <Show when={(props.issueCount ?? 0) > 0}>
              <div class="absolute -top-1.5 -right-1.5 z-20">
                <IssueBadge count={props.issueCount ?? 0} />
              </div>
            </Show>

            <div
              class={[
                "gi-board-card relative aspect-[7/12] rounded-[12px] overflow-hidden transition-all bg-[var(--gi-editor-surface-elevated)]",
                { "opacity-60 grayscale-[0.65]": isDefeated() },
                props.isSelected
                  ? "ring-2 ring-[var(--gi-editor-accent)] ring-offset-2 ring-offset-[var(--gi-editor-bg-canvas)] shadow-[var(--gi-editor-selected-card-shadow)]"
                  : props.isActive && !isDefeated()
                    ? "ring-2 ring-[var(--gi-editor-success)]/85 shadow-[var(--gi-editor-active-card-shadow)]"
                    : "shadow-[var(--gi-editor-shadow)]",
              ]}
            >
              <img
                src={getImageUrl(char().definition, "card")}
                alt={charName()}
                draggable="false"
                class="gi-card-face-img"
              />
              <div
                aria-hidden="true"
                class="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/82 via-black/38 to-transparent pointer-events-none"
              />

              <Show when={isDefeated()}>
                <div class="absolute inset-0 flex items-center justify-center bg-black/35 pointer-events-none">
                  <Badge tone="danger">{t("defeated")}</Badge>
                </div>
              </Show>

              <div class="absolute top-1.5 left-1.5 right-1.5 flex items-start justify-between gap-1 pointer-events-none">
                <div
                  data-no-drag
                  title={t("board.hpWheelHint")}
                  onClick={(e) => e.stopPropagation()}
                  onDblClick={(e) => e.stopPropagation()}
                  onWheel={onHpWheel}
                  class={[
                    "pointer-events-auto cursor-ns-resize px-1.5 py-[2px] rounded-full text-[10px] leading-[14px] font-bold text-white gi-tabular border border-white/25 backdrop-blur-md shadow-sm hover:scale-105 hover:brightness-110 active:scale-95 transition-transform",
                    isDefeated() ? "bg-black/65" : "bg-[#c42424]/88",
                  ]}
                >
                  {char().variables.health}
                  <span class="gi-char-hp-max text-[9px] opacity-80">
                    /{char().variables.maxHealth}
                  </span>
                </div>

                <Show when={(energyInfo()?.max ?? 0) > 0}>
                  <div
                    data-no-drag
                    title={t("board.energyPipHint")}
                    onClick={(e) => e.stopPropagation()}
                    onDblClick={(e) => e.stopPropagation()}
                    onWheel={onEnergyWheel}
                    class="pointer-events-auto flex flex-col items-end gap-[3px] px-[5px] py-[5px] rounded-full bg-black/50 hover:bg-black/68 border border-white/15 hover:border-white/30 backdrop-blur-md transition"
                  >
                    <For each={energyLevels()}>
                      {(level) => {
                        const filled = () => (energyInfo()?.current ?? 0) >= level;
                        const special = () => Boolean(energyInfo()?.isSpecial);
                        return (
                          <button
                            type="button"
                            disabled={isDefeated()}
                            aria-label={t("board.energyPipHint")}
                            onClick={(e) => {
                              e.stopPropagation();
                              setEnergyLevel(level);
                            }}
                            class={[
                              "gi-char-energy-pip",
                              filled()
                                ? special()
                                  ? "gi-char-energy-pip-special"
                                  : "gi-char-energy-pip-filled"
                                : "gi-char-energy-pip-empty",
                              isDefeated()
                                ? "cursor-default"
                                : "cursor-pointer hover:scale-125",
                            ]}
                          />
                        );
                      }}
                    </For>
                  </div>
                </Show>
              </div>

              <div class="absolute inset-x-1.5 bottom-1.5 flex flex-col gap-1 pointer-events-none">
                <Show when={char().entities.length > 0}>
                  <div class="pointer-events-auto flex items-center gap-0.5 flex-wrap">
                    <For each={char().entities.slice(0, 4)}>
                      {(entity, entityIndex) => {
                        const counter = () => getEntityCounterValue(entity);
                        const isDraggingEntity = () => {
                          const active = dragItem();
                          return Boolean(
                            active &&
                              active.kind === "entity" &&
                              active.entityId === entity.id,
                          );
                        };
                        return (
                          <div
                            role="button"
                            tabindex={0}
                            draggable="true"
                            title={`${getDefinitionName(entity.definition, locale())} · ${t("board.cardDragHint")}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              openModal(() => (
                                <DetailModal
                                  kind="entity"
                                  entityId={entity.id}
                                />
                              ));
                            }}
                            onDblClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                e.stopPropagation();
                                openModal(() => (
                                  <DetailModal
                                    kind="entity"
                                    entityId={entity.id}
                                  />
                                ));
                              }
                            }}
                            onDragStart={(e) => {
                              e.stopPropagation();
                              if (e.dataTransfer) {
                                e.dataTransfer.effectAllowed = "move";
                                e.dataTransfer.setData(
                                  "text/plain",
                                  String(entity.id),
                                );
                              }
                              applyDragImage(e, e.currentTarget);
                              setDragItem({
                                kind: "entity",
                                target: {
                                  kind: "characterEntities",
                                  characterId: char().id,
                                },
                                index: entityIndex(),
                                entityId: entity.id,
                              });
                            }}
                            onDragEnd={() => setDragItem(null)}
                            class={[
                              "relative gi-char-entity-icon gi-card-pop rounded-[4px] bg-black/65 border border-white/25 overflow-hidden cursor-grab active:cursor-grabbing hover:scale-110 transition-transform",
                              isDraggingEntity() ? "gi-dragging" : "",
                            ]}
                          >
                            <img
                              src={getImageUrl(entity.definition, "icon")}
                              alt=""
                              draggable="false"
                              class="w-full h-full object-contain"
                            />
                            <Show when={typeof counter() === "number"}>
                              <span class="absolute right-0 bottom-0 px-0.5 bg-black/88 text-white text-[8px] font-bold leading-none rounded-tl-[3px] gi-tabular">
                                {counter()}
                              </span>
                            </Show>
                          </div>
                        );
                      }}
                    </For>
                    <Show when={char().entities.length > 4}>
                      <span class="px-1 rounded-full bg-black/75 text-white text-[9px] font-semibold gi-tabular">
                        +{char().entities.length - 4}
                      </span>
                    </Show>
                  </div>
                </Show>
                <div class="gi-char-name flex items-center gap-1 min-w-0 text-[11px] font-medium text-white drop-shadow-sm">
                  <Show when={props.isActive && !isDefeated()}>
                    <span
                      aria-hidden="true"
                      class="w-1.5 h-1.5 rounded-full bg-[var(--gi-editor-success)] shadow-[0_0_6px_var(--gi-editor-success)] shrink-0"
                    />
                  </Show>
                  <span class="truncate">{charName()}</span>
                </div>
              </div>
            </div>
          </div>
        );
      }}
    </Show>
  );
}

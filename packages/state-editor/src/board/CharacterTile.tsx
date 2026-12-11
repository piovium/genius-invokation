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

import { For, Show, createMemo, createSignal, onCleanup } from "solid-js";
import type { CharacterState } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import { formatCharacterEnergyLabels } from "../i18n";
import { EntityDetailModal } from "../inspector/modals/EntityDetailModal";
import { getImageUrl } from "../state/assets";
import { getDefinitionName } from "../state/catalog";
import {
  AURA_META,
  EDITABLE_AURA_SET,
  type EditableAura,
} from "../state/constants";
import {
  getCharacter,
  getCharacterEnergy,
  getEntityCounterValue,
} from "../state/lookup";
import { defeatCharacter, reviveCharacter } from "../state/mutations";
import type { EditorDragItem, PlayerIndex } from "../state/types";
import { Badge, IssueBadge } from "../ui/Controls";
import {
  applyCardDragImage,
  createZoneDropHandlers,
  isNoDragTarget,
} from "../ui/dnd";

export function createWheelStepper(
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
  const energyMax = createMemo(() => energyInfo()?.max ?? 0);
  const energyLevels = createMemo(() =>
    Array.from({ length: energyMax() }, (_, idx) => energyMax() - idx),
  );

  const [scrubPreviewHp, setScrubPreviewHp] = createSignal<number | null>(null);
  const [scrubbingHp, setScrubbingHp] = createSignal(false);
  let activeScrubCleanup: (() => void) | undefined;

  onCleanup(() => {
    activeScrubCleanup?.();
  });

  const defeated = () => {
    const preview = scrubPreviewHp();
    if (preview !== null) {
      return preview <= 0;
    }
    return props.character ? props.character.variables.alive === 0 : false;
  };

  const displayedHp = () => {
    const preview = scrubPreviewHp();
    if (preview !== null) {
      return preview;
    }
    return props.character ? props.character.variables.health : 0;
  };

  const hpPercent = () => {
    const ch = props.character;
    if (!ch || defeated() || ch.variables.maxHealth <= 0) {
      return 0;
    }
    return Math.min(
      100,
      Math.max(0, (displayedHp() / ch.variables.maxHealth) * 100),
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
    if (entities.length <= 4) {
      return { items: entities, overflow: 0 };
    }
    return { items: entities.slice(0, 3), overflow: entities.length - 3 };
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
      data-active={props.isActive && !defeated() ? "true" : "false"}
      draggable={props.character ? "true" : "false"}
      onDragStart={(event) => {
        if (!props.character || isNoDragTarget(event.target)) {
          event.preventDefault();
          return;
        }
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", String(props.character.id));
        }
        applyCardDragImage(event, event.currentTarget);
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
        "gi-char-tile relative aspect-[7/12] rounded-[11px] border select-none min-w-0",
        props.character ? "cursor-grab active:cursor-grabbing" : "",
        props.isSelected
          ? "border-[var(--gi-editor-accent)] ring-2 ring-[var(--gi-editor-accent)] shadow-[var(--gi-editor-selected-card-shadow)]"
          : props.isActive && !defeated()
            ? "border-[var(--gi-editor-success)]/85 shadow-[var(--gi-editor-active-card-shadow)]"
            : "border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-subtle)] shadow-[var(--gi-editor-shadow)] hover:border-[var(--gi-editor-accent)]/65",
        activeOffsetClass(),
        isDraggingSelf() ? "gi-dragging" : "",
        drop.dropClass(),
      ]}
    >
      <Show
        when={props.character}
        fallback={
          <button
            type="button"
            aria-pressed={props.isSelected ? "true" : "false"}
            title={tileTitle()}
            onClick={() => props.onClick()}
            onDblClick={() => props.onDoubleClick?.()}
            class="gi-char-card-trigger gi-char-empty-slot w-full h-full flex flex-col items-center justify-between p-2 rounded-[10px] text-[11px] text-[var(--gi-editor-text-tertiary)] hover:text-[var(--gi-editor-text-secondary)] transition cursor-pointer"
          >
            <div class="w-full flex items-center justify-between gap-1">
              <span class="text-[10px] font-semibold opacity-75 gi-tabular">
                #{props.index + 1}
              </span>
              <IssueBadge count={props.issueCount} />
            </div>
            <span class="w-5 h-5 rounded-full border border-dashed border-current/45 flex items-center justify-center text-[12px] opacity-65">
              +
            </span>
            <span class="text-[11px] font-medium truncate max-w-full">
              {t("unselected")}
            </span>
          </button>
        }
      >
        {(character) => {
          const name = () => getDefinitionName(character().definition, locale());
          const adjustHp = (delta: number, coalesce = false) => {
            if (delta === 0) {
              return;
            }
            const charId = character().id;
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
            if (delta === 0) {
              return;
            }
            const info = energyInfo();
            if (!info) {
              return;
            }
            const charId = character().id;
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
            if (!info || defeated()) {
              return;
            }
            const charId = character().id;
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

          const handleHpPointerDown = (event: PointerEvent) => {
            if (
              event.button !== 0 ||
              (event.target instanceof Element &&
                event.target.closest("button"))
            ) {
              return;
            }
            event.preventDefault();
            event.stopPropagation();
            activeScrubCleanup?.();
            const target = event.currentTarget as HTMLElement;
            target.setPointerCapture(event.pointerId);
            const charId = character().id;
            const startX = event.clientX;
            const startHp =
              character().variables.alive === 0
                ? 0
                : character().variables.health;
            setScrubbingHp(true);
            setScrubPreviewHp(startHp);
            document.body.style.cursor = "ew-resize";

            const cleanup = () => {
              document.body.style.cursor = "";
              setScrubbingHp(false);
              setScrubPreviewHp(null);
              target.removeEventListener("pointermove", onPointerMove);
              target.removeEventListener("pointerup", onPointerEnd);
              target.removeEventListener("pointercancel", onPointerCancel);
              window.removeEventListener("keydown", onKeyDown);
              if (activeScrubCleanup === cleanup) {
                activeScrubCleanup = undefined;
              }
            };
            activeScrubCleanup = cleanup;

            const onPointerMove = (moveEvent: PointerEvent) => {
              const step = Math.trunc((moveEvent.clientX - startX) / 10);
              setScrubPreviewHp(Math.max(0, startHp + step));
            };

            const onPointerEnd = () => {
              const finalHp = scrubPreviewHp();
              cleanup();
              if (finalHp !== null && finalHp !== startHp) {
                updateState((draft) => {
                  const targetChar = getCharacter(draft, charId);
                  if (!targetChar) {
                    return false;
                  }
                  if (targetChar.variables.alive === 0 && finalHp > 0) {
                    reviveCharacter(draft, charId);
                    targetChar.variables.health = finalHp;
                    return;
                  }
                  if (finalHp <= 0) {
                    return defeatCharacter(draft, charId);
                  }
                  targetChar.variables.health = finalHp;
                });
              }
            };

            const onPointerCancel = () => {
              cleanup();
            };

            const onKeyDown = (keyEvent: KeyboardEvent) => {
              if (keyEvent.key === "Escape") {
                keyEvent.preventDefault();
                cleanup();
              }
            };

            target.addEventListener("pointermove", onPointerMove);
            target.addEventListener("pointerup", onPointerEnd);
            target.addEventListener("pointercancel", onPointerCancel);
            window.addEventListener("keydown", onKeyDown);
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
            <div class="relative w-full h-full rounded-[10px] overflow-hidden bg-[var(--gi-editor-surface-subtle)]">
              <button
                type="button"
                aria-label={name()}
                aria-pressed={props.isSelected ? "true" : "false"}
                title={tileTitle()}
                onClick={() => props.onClick()}
                onDblClick={() => props.onDoubleClick?.()}
                class="gi-char-card-trigger block w-full h-full cursor-pointer"
              >
                <img
                  src={getImageUrl(character().definition, "card")}
                  alt={name()}
                  draggable="false"
                  class={[
                    "w-full h-full object-cover object-center block transition-[opacity,filter,transform] duration-200",
                    defeated() ? "grayscale opacity-45" : "",
                  ]}
                  loading="lazy"
                />
              </button>

              {/* Top-left stack: HP Pill + Elemental Aura Icons */}
              <div class="absolute top-1.5 left-1.5 z-20 flex flex-col items-start gap-1 pointer-events-none">
                <div
                  data-no-drag
                  draggable="false"
                  title={t("board.hpScrubHint")}
                  onClick={(event) => event.stopPropagation()}
                  onPointerDown={handleHpPointerDown}
                  onWheel={onHpWheel}
                  onDblClick={(event) => event.stopPropagation()}
                  class={[
                    "gi-char-hud-pill gi-char-hp-badge pointer-events-auto inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold shadow-sm gi-tabular cursor-ew-resize transition-transform duration-100",
                    defeated()
                      ? "bg-black/65 border border-white/20 text-white/75"
                      : "text-white",
                    scrubbingHp() ? "scale-110 ring-2 ring-white/50" : "",
                  ]}
                >
                  <Show when={!defeated()}>
                    <button
                      type="button"
                      tabindex={-1}
                      aria-label={t("board.hpDecAria", { name: name() })}
                      disabled={character().variables.health <= 0}
                      onClick={(event) => {
                        event.stopPropagation();
                        adjustHp(-1);
                      }}
                      class="gi-char-quick-step"
                    >
                      −
                    </button>
                  </Show>
                  <span class="px-0.5 leading-none select-none">
                    {displayedHp()}
                    <Show
                      when={
                        !defeated() &&
                        displayedHp() !== character().variables.maxHealth
                      }
                    >
                      <span class="gi-char-hp-max opacity-75 font-medium">
                        /{character().variables.maxHealth}
                      </span>
                    </Show>
                  </span>
                  <button
                    type="button"
                    tabindex={-1}
                    aria-label={
                      defeated()
                        ? t("board.reviveAria", { name: name() })
                        : t("board.hpIncAria", { name: name() })
                    }
                    onClick={(event) => {
                      event.stopPropagation();
                      adjustHp(1);
                    }}
                    class="gi-char-quick-step"
                  >
                    +
                  </button>
                </div>

                <Show when={auraIcons().length > 0}>
                  <div class="gi-char-hud-pill flex items-center gap-0.5 rounded-full bg-black/65 border border-white/15 px-1 py-0.5">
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

              {/* Right-edge: GI-TCG Vertical Energy Pips (click + wheel) */}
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
                        data-no-drag
                        draggable="false"
                        onClick={(event) => event.stopPropagation()}
                        onWheel={(event) => {
                          if (defeated()) {
                            return;
                          }
                          onEnergyWheel(event);
                        }}
                        class={[
                          "gi-char-hud-pill absolute top-1.5 right-1.5 z-10 inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm gi-tabular",
                          info().isSpecial
                            ? "gi-char-energy-badge-special"
                            : "gi-char-energy-badge",
                        ]}
                        title={`${info().label} ${info().current}/${info().max} · ${t("board.energyScrollHint")}`}
                      >
                        <span class="px-0.5 leading-none">
                          {info().current}/{info().max}
                        </span>
                      </div>
                    }
                  >
                    <div
                      data-no-drag
                      draggable="false"
                      onClick={(event) => event.stopPropagation()}
                      onWheel={(event) => {
                        if (defeated()) {
                          return;
                        }
                        onEnergyWheel(event);
                      }}
                      class="gi-char-hud-pill gi-char-energy-rail absolute top-1.5 right-1.5 z-10 flex flex-col items-center gap-1 rounded-full bg-black/50 border border-white/15 px-1 py-1.5"
                      title={`${info().label} ${info().current}/${info().max} · ${t("board.energyScrollHint")}`}
                    >
                      <div class="gi-char-energy-pips flex flex-col items-center gap-1">
                        <For each={energyLevels()} keyed={(level) => level}>
                          {(level) => {
                            const filled = () => info().current >= level();
                            return (
                              <button
                                type="button"
                                tabindex={-1}
                                disabled={defeated()}
                                aria-label={t("energyPipAria", {
                                  label: info().label,
                                  value: level(),
                                })}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setEnergyLevel(level());
                                }}
                                onDblClick={(event) => event.stopPropagation()}
                                class={[
                                  "gi-char-energy-pip",
                                  defeated()
                                    ? "cursor-default"
                                    : "cursor-pointer hover:scale-125",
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
                      </div>
                    </div>
                  </Show>
                )}
              </Show>

              {/* Defeated Overlay */}
              <Show when={defeated()}>
                <div class="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35">
                  <span class="rounded-full bg-black/75 border border-white/20 px-2 py-0.5 text-[10px] font-semibold text-white">
                    {t("defeated")}
                  </span>
                </div>
              </Show>

              {/* Bottom Frosted Card Scrim: Equipment/Status Icons + Name + HP Bar */}
              <div class="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col justify-end bg-gradient-to-t from-black/88 via-black/62 to-transparent pt-5 pb-1 px-1.5">
                <Show when={character().entities.length > 0}>
                  <div class="mb-1 flex flex-wrap items-center justify-center gap-1">
                    <For
                      each={displayedEntities().items}
                      keyed={(entity) => entity.id}
                    >
                      {(entity) => {
                        const entityName = () =>
                          getDefinitionName(entity().definition, locale());
                        const badgeCount = () => getEntityCounterValue(entity());
                        return (
                          <div
                            data-no-drag
                            title={t("board.dblClickInspect", {
                              name: entityName(),
                            })}
                            onClick={(event) => {
                              event.stopPropagation();
                              props.onClick();
                            }}
                            onDblClick={(event) => {
                              event.stopPropagation();
                              const entityId = entity().id;
                              openModal(() => (
                                <EntityDetailModal
                                  area="characterEntities"
                                  entityId={entityId}
                                />
                              ));
                            }}
                            class="pointer-events-auto relative shrink-0 cursor-pointer hover:scale-110 transition-transform"
                          >
                            <img
                              src={getImageUrl(entity().definition, "icon")}
                              alt={entityName()}
                              draggable="false"
                              class="gi-char-entity-icon rounded-[4px] object-cover object-center border border-white/30 bg-black/50 block"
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
                      <span class="px-1 h-4 rounded-[4px] bg-black/65 border border-white/20 text-[9px] font-semibold text-white/90 flex items-center gi-tabular">
                        +{displayedEntities().overflow}
                      </span>
                    </Show>
                  </div>
                </Show>

                <div class="flex items-center justify-center gap-1 min-w-0">
                  <span class="gi-char-name text-[11px] font-semibold text-white truncate drop-shadow-xs">
                    {name()}
                  </span>
                  <Show when={!defeated() && props.isActive}>
                    <Badge
                      tone="success"
                      class="!px-1 !py-0 text-[9px] shrink-0 !bg-[var(--gi-editor-success)]/90 !text-white border border-white/30"
                    >
                      {t("active")}
                    </Badge>
                  </Show>
                  <IssueBadge count={props.issueCount} />
                </div>

                {/* Embedded Slim HP Hairline */}
                <div class="mt-1 w-full h-[3px] rounded-full bg-white/20 overflow-hidden">
                  <div
                    class={[
                      "h-full rounded-full transition-[width,background-color] duration-200",
                      hpBarToneClass(),
                    ]}
                    style={{ width: `${hpPercent()}%` }}
                  />
                </div>
              </div>
            </div>
          );
        }}
      </Show>
    </div>
  );
}

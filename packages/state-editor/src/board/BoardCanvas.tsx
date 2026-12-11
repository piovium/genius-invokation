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
import type { EntityState } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import { CatalogPickerModal } from "../inspector/CatalogPickerModal";
import { DetailModal } from "../inspector/DetailModal";
import { confirmEquipEntity, openEntityListPicker } from "../inspector/EntityListPanel";
import { getDefinitionName, getImageUrl } from "../state/catalog";
import { getPhaseShortLabel } from "../state/constants";
import {
  canDropDragItem,
  drawTopCard,
  getEntityCounterValue,
  getEntityList,
  isSameEntityListTarget,
  isSameSection,
  moveEntity,
  replaceCharacter,
  sectionKey,
  sortDiceList,
  swapCharacters,
} from "../state/ops";
import type {
  EditorDragItem,
  EditorSection,
  EntityListTarget,
  PlayerIndex,
  ValidationIssue,
} from "../state/types";
import { Badge, IssueBadge } from "../ui/Controls";
import { DiceIcon } from "../ui/DiceIcon";
import {
  applyDragImage,
  computeInsertIndex,
  createInsertDropHandlers,
  createZoneDropHandlers,
} from "../ui/dnd";
import { CharacterTile } from "./CharacterTile";

function ZoneGridCard(props: {
  who: PlayerIndex;
  area: "supports" | "summons";
  title: string;
  items: readonly EntityState[];
  maxCount: number;
  selected: boolean;
  issueCount: number;
  onSelect: () => void;
}) {
  const {
    gameState,
    updateState,
    dragItem,
    setDragItem,
    openModal,
    locale,
    notify,
    t,
  } = useStateEditorContext();
  const target = (): EntityListTarget => ({
    kind: "area",
    who: props.who,
    area: props.area,
  });
  const zoneDrop = createZoneDropHandlers({
    dragItem,
    setDragItem,
    canAccept: (item) => canDropDragItem(gameState(), item, target()),
    onDrop: (item) => {
      if (item.kind !== "entity") {
        return;
      }
      const dest = target();
      updateState((draft) => {
        moveEntity(draft, item.target, item.index, dest);
      });
    },
  });
  const visible = () => props.items.slice(0, 4);
  const emptyCount = () =>
    Math.max(0, Math.min(4, props.maxCount) - visible().length);
  const isFull = () => props.maxCount > 0 && props.items.length >= props.maxCount;

  return (
    <div
      role="button"
      tabindex={0}
      aria-pressed={props.selected ? "true" : "false"}
      title={t("board.zoneDblClickAdd")}
      onClick={() => props.onSelect()}
      onDblClick={() => {
        props.onSelect();
        if (!isFull()) {
          openEntityListPicker(
            { gameState, updateState, openModal, locale, notify, t },
            target(),
          );
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          props.onSelect();
        }
      }}
      onDragEnter={zoneDrop.onDragEnter}
      onDragOver={zoneDrop.onDragOver}
      onDragLeave={zoneDrop.onDragLeave}
      onDrop={zoneDrop.onDrop}
      class={[
        "gi-zone-shell w-full h-full min-h-[92px] p-2 rounded-[12px] border text-left transition-all flex flex-col justify-between gap-1.5 cursor-pointer",
        props.selected
          ? "border-[var(--gi-editor-accent)] ring-1 ring-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] shadow-sm"
          : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
        zoneDrop.dropClass(),
      ]}
    >
      <div class="flex items-center justify-between gap-1 w-full">
        <span class="gi-board-zone-title text-[11px] font-semibold text-[var(--gi-editor-text)] truncate">
          {props.title}
        </span>
        <div class="flex items-center gap-1 shrink-0">
          <IssueBadge count={props.issueCount} />
          <span
            class={[
              "gi-board-meta text-[11px] gi-tabular",
              isFull()
                ? "font-semibold text-[var(--gi-editor-warning-text)]"
                : "font-medium text-[var(--gi-editor-text-secondary)]",
            ]}
          >
            {props.items.length}/{props.maxCount}
          </span>
        </div>
      </div>

      <div class="gi-zone-entity-grid mx-auto w-full">
        <For each={visible()}>
          {(entity, idx) => {
            const counter = () => getEntityCounterValue(entity);
            const isDraggingSelf = () => {
              const active = dragItem();
              return Boolean(
                active &&
                  active.kind === "entity" &&
                  active.entityId === entity.id,
              );
            };
            const cardDrop = createInsertDropHandlers({
              axis: "horizontal",
              dragItem,
              setDragItem,
              canAccept: (item) => {
                if (item.kind !== "entity") {
                  return false;
                }
                const dest = target();
                if (isSameEntityListTarget(item.target, dest)) {
                  return item.index !== idx();
                }
                return canDropDragItem(gameState(), item, dest);
              },
              onDrop: (item, position) => {
                if (item.kind !== "entity") {
                  return;
                }
                const dest = target();
                const same = isSameEntityListTarget(item.target, dest);
                const toIndex = computeInsertIndex(
                  item.index,
                  idx(),
                  position,
                  same,
                );
                updateState((draft) => {
                  moveEntity(draft, item.target, item.index, dest, toIndex);
                });
              },
            });
            return (
              <div
                draggable="true"
                title={`${getDefinitionName(entity.definition, locale())} · ${t("board.cardDragHint")}`}
                onDblClick={(e) => {
                  e.stopPropagation();
                  openModal(() => (
                    <DetailModal kind="entity" entityId={entity.id} />
                  ));
                }}
                onDragStart={(e) => {
                  e.stopPropagation();
                  if (e.dataTransfer) {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", String(entity.id));
                  }
                  applyDragImage(e, e.currentTarget);
                  setDragItem({
                    kind: "entity",
                    target: target(),
                    index: idx(),
                    entityId: entity.id,
                  });
                }}
                onDragEnd={() => setDragItem(null)}
                onDragEnter={cardDrop.onDragEnter}
                onDragOver={cardDrop.onDragOver}
                onDragLeave={cardDrop.onDragLeave}
                onDrop={cardDrop.onDrop}
                class={[
                  "gi-card-pop relative aspect-[7/10] cursor-grab active:cursor-grabbing",
                  isDraggingSelf() ? "gi-dragging" : "",
                  cardDrop.insertClass(),
                ]}
              >
                <div class="gi-board-card relative w-full h-full rounded-[6px] overflow-hidden bg-[var(--gi-editor-surface-elevated)]">
                  <img
                    src={getImageUrl(entity.definition, "card")}
                    alt={getDefinitionName(entity.definition, locale())}
                    draggable="false"
                    class="gi-card-face-img"
                  />
                  <Show when={typeof counter() === "number"}>
                    <span class="gi-entity-counter">{counter()}</span>
                  </Show>
                </div>
              </div>
            );
          }}
        </For>
        <For each={Array.from({ length: emptyCount() })}>
          {() => (
            <div
              aria-hidden="true"
              class="gi-zone-empty-slot aspect-[7/10] rounded-[6px]"
            />
          )}
        </For>
      </div>

      <Show when={props.items.length > 4}>
        <div class="text-[10px] text-[var(--gi-editor-text-secondary)] text-center gi-tabular">
          {t("board.moreCount", { count: props.items.length - 4 })}
        </div>
      </Show>
    </div>
  );
}

function PlayerHalfBoard(props: {
  who: PlayerIndex;
  mirrored?: boolean;
  issueCounts: ReadonlyMap<string, number>;
}) {
  const {
    gameState,
    updateState,
    dragItem,
    setDragItem,
    openModal,
    selectedSection,
    selectSection,
    locale,
    t,
    notify,
  } = useStateEditorContext();
  const player = () => gameState().players[props.who];
  const isCurrentTurn = () => gameState().currentTurn === props.who;
  const isSelected = (section: EditorSection) =>
    isSameSection(selectedSection(), section);
  const issueCount = (section: EditorSection) =>
    props.issueCounts.get(sectionKey(section)) ?? 0;
  const sortedDice = createMemo(() => sortDiceList(player().dice));

  const openChar = (characterIndex: number) => {
    selectSection(
      { kind: "character", who: props.who, characterIndex },
      { openInspector: false },
    );
  };

  const canDrawOne = () =>
    player().pile.length > 0 &&
    player().hands.length < gameState().config.maxHandsCount;

  const topPileCard = () => player().pile[0] ?? null;

  const handsTarget = (): EntityListTarget => ({
    kind: "collection",
    who: props.who,
    area: "hands",
  });
  const handsDrop = createZoneDropHandlers({
    dragItem,
    setDragItem,
    canAccept: (item) => canDropDragItem(gameState(), item, handsTarget()),
    onDrop: (item) => {
      if (item.kind !== "entity") {
        return;
      }
      const dest = handsTarget();
      const drewFromOwnPile =
        item.target.kind === "collection" &&
        item.target.area === "pile" &&
        item.target.who === props.who;
      updateState((draft) => {
        moveEntity(draft, item.target, item.index, dest);
      });
      if (drewFromOwnPile) {
        notify(t("toast.drewCard", { who: props.who }), { undoable: true });
      }
    },
  });

  const openZonePicker = (
    target: EntityListTarget,
    section: EditorSection,
    isFull?: boolean,
  ) => {
    selectSection(section, { openInspector: false });
    if (!isFull) {
      openEntityListPicker(
        { gameState, updateState, openModal, locale, notify, t },
        target,
      );
    }
  };

  const pileTarget = (): EntityListTarget => ({
    kind: "collection",
    who: props.who,
    area: "pile",
  });
  const pileDrop = createZoneDropHandlers({
    dragItem,
    setDragItem,
    canAccept: (item) => canDropDragItem(gameState(), item, pileTarget()),
    onDrop: (item) => {
      if (item.kind !== "entity") {
        return;
      }
      const dest = pileTarget();
      updateState((draft) => {
        moveEntity(draft, item.target, item.index, dest);
      });
    },
  });

  const combatTarget = (): EntityListTarget => ({
    kind: "area",
    who: props.who,
    area: "combatStatuses",
  });
  const combatDrop = createZoneDropHandlers({
    dragItem,
    setDragItem,
    canAccept: (item) => canDropDragItem(gameState(), item, combatTarget()),
    onDrop: (item) => {
      if (item.kind !== "entity") {
        return;
      }
      const dest = combatTarget();
      updateState((draft) => {
        moveEntity(draft, item.target, item.index, dest);
      });
    },
  });

  const handleDropToCharacter = (
    item: EditorDragItem,
    characterIndex: number,
  ) => {
    const who = props.who;
    if (item.kind === "character") {
      updateState((draft) => {
        swapCharacters(draft, who, item.index, characterIndex);
      });
      selectSection(
        { kind: "character", who, characterIndex },
        { openInspector: false },
      );
      notify(t("toast.swappedCharacters"), { undoable: true });
      return;
    }
    if (item.kind !== "entity") {
      return;
    }
    const targetCharacter = player().characters[characterIndex];
    const entity = getEntityList(gameState(), item.target)?.[item.index];
    if (!targetCharacter || !entity) {
      return;
    }
    if (entity.definition.type === "equipment") {
      confirmEquipEntity(
        { gameState, updateState, openModal, locale, notify, t },
        item.target,
        item.index,
        who,
        characterIndex,
      );
      return;
    }
    updateState((draft) => {
      moveEntity(draft, item.target, item.index, {
        kind: "characterEntities",
        characterId: targetCharacter.id,
      });
    });
  };

  const isTopPileDragging = () => {
    const top = topPileCard();
    const active = dragItem();
    return Boolean(
      top && active && active.kind === "entity" && active.entityId === top.id,
    );
  };

  const edgeDock = (
    <div class="flex items-center gap-2 flex-wrap min-w-0">
      <div
        class={[
          "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 border transition-all shrink-0",
          isSelected({ kind: "playerInfo", who: props.who })
            ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
            : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
        ]}
      >
        <button
          type="button"
          title={t("board.flipTurnTitle")}
          aria-label={t("board.flipTurnTitle")}
          onClick={(e) => {
            e.stopPropagation();
            const who = props.who;
            updateState((draft) => {
              if (draft.currentTurn === who) {
                return false;
              }
              draft.currentTurn = who;
            });
          }}
          class="w-4 h-4 rounded-full flex items-center justify-center hover:scale-125 transition-transform cursor-pointer shrink-0"
        >
          <span
            aria-hidden="true"
            class={[
              "w-2 h-2 rounded-full transition-all",
              isCurrentTurn()
                ? "bg-[var(--gi-editor-success)] ring-[3px] ring-[var(--gi-editor-success-soft)]"
                : "bg-[var(--gi-editor-border-strong)]",
            ]}
          />
        </button>
        <button
          type="button"
          onClick={() => selectSection({ kind: "playerInfo", who: props.who })}
          class="text-[12px] font-semibold cursor-pointer flex items-center gap-1.5"
        >
          <span>{t("playerShort", { who: props.who })}</span>
          <Show when={player().declaredEnd}>
            <Badge tone="warning">{t("endedBadge")}</Badge>
          </Show>
          <IssueBadge count={issueCount({ kind: "playerInfo", who: props.who })} />
        </button>
      </div>

      <button
        type="button"
        onClick={() => selectSection({ kind: "deckImport", who: props.who })}
        class={[
          "px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer transition-all",
          isSelected({ kind: "deckImport", who: props.who })
            ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] ring-1 ring-[var(--gi-editor-accent)]"
            : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)] text-[var(--gi-editor-text-secondary)]",
        ]}
      >
        {t("deck")}
      </button>

      <div
        role="button"
        tabindex={0}
        aria-pressed={isSelected({ kind: "hands", who: props.who }) ? "true" : "false"}
        title={t("board.zoneDblClickAdd")}
        onClick={() => selectSection({ kind: "hands", who: props.who })}
        onDblClick={() =>
          openZonePicker(
            handsTarget(),
            { kind: "hands", who: props.who },
            player().hands.length >= gameState().config.maxHandsCount,
          )
        }
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            selectSection({ kind: "hands", who: props.who });
          }
        }}
        onDragEnter={handsDrop.onDragEnter}
        onDragOver={handsDrop.onDragOver}
        onDragLeave={handsDrop.onDragLeave}
        onDrop={handsDrop.onDrop}
        class={[
          "gi-hands-dock flex-1 min-w-[140px] px-2.5 py-1 rounded-[10px] border flex items-center justify-between gap-2 cursor-pointer transition-all",
          isSelected({ kind: "hands", who: props.who })
            ? "border-[var(--gi-editor-accent)] ring-1 ring-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)]"
            : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
          handsDrop.dropClass(),
        ]}
      >
        <span class="gi-board-zone-title text-[11px] font-semibold text-[var(--gi-editor-text)] whitespace-nowrap shrink-0">
          {t("hands")}
        </span>
        <Show
          when={player().hands.length > 0}
          fallback={
            <div class="gi-hand-strip-height flex-1 min-w-0 flex items-center justify-center">
              <div class="flex items-center -space-x-1.5 opacity-55">
                <For each={[0, 1, 2]}>
                  {() => (
                    <span
                      aria-hidden="true"
                      class="w-3.5 aspect-[7/12] rounded-[3px] gi-zone-empty-slot"
                    />
                  )}
                </For>
              </div>
            </div>
          }
        >
          <div
            class={[
              "gi-hand-strip gi-hand-strip-height flex-1 min-w-0 flex items-center",
              player().hands.length > 5 ? "gi-hand-fan-dense" : "gap-1",
              props.mirrored ? "gi-hand-fan-opp" : "gi-hand-fan-self",
            ]}
          >
            <For each={player().hands.slice(0, 10)}>
              {(card, idx) => {
                const isDraggingSelf = () => {
                  const active = dragItem();
                  return Boolean(
                    active &&
                      active.kind === "entity" &&
                      active.entityId === card.id,
                  );
                };
                const handCardDrop = createInsertDropHandlers({
                  axis: "horizontal",
                  dragItem,
                  setDragItem,
                  canAccept: (item) => {
                    if (item.kind !== "entity") {
                      return false;
                    }
                    const dest = handsTarget();
                    if (isSameEntityListTarget(item.target, dest)) {
                      return item.index !== idx();
                    }
                    return canDropDragItem(gameState(), item, dest);
                  },
                  onDrop: (item, position) => {
                    if (item.kind !== "entity") {
                      return;
                    }
                    const dest = handsTarget();
                    const same = isSameEntityListTarget(item.target, dest);
                    const toIndex = computeInsertIndex(
                      item.index,
                      idx(),
                      position,
                      same,
                    );
                    updateState((draft) => {
                      moveEntity(draft, item.target, item.index, dest, toIndex);
                    });
                  },
                });
                return (
                  <div
                    draggable="true"
                    title={`${getDefinitionName(card.definition, locale())} · ${t("board.cardDragHint")}`}
                    onDblClick={(e) => {
                      e.stopPropagation();
                      openModal(() => (
                        <DetailModal kind="entity" entityId={card.id} />
                      ));
                    }}
                    onDragStart={(e) => {
                      e.stopPropagation();
                      if (e.dataTransfer) {
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", String(card.id));
                      }
                      applyDragImage(e, e.currentTarget);
                      setDragItem({
                        kind: "entity",
                        target: handsTarget(),
                        index: idx(),
                        entityId: card.id,
                      });
                    }}
                    onDragEnd={() => setDragItem(null)}
                    onDragEnter={handCardDrop.onDragEnter}
                    onDragOver={handCardDrop.onDragOver}
                    onDragLeave={handCardDrop.onDragLeave}
                    onDrop={handCardDrop.onDrop}
                    class={[
                      "gi-hand-thumb gi-card-pop aspect-[7/12] rounded-[4px] overflow-visible shrink-0 cursor-grab active:cursor-grabbing",
                      isDraggingSelf() ? "gi-dragging" : "",
                      handCardDrop.insertClass(),
                    ]}
                  >
                    <div class="w-full h-full rounded-[4px] overflow-hidden">
                      <img
                        src={getImageUrl(card.definition, "card")}
                        alt={getDefinitionName(card.definition, locale())}
                        draggable="false"
                        class="gi-card-face-img"
                      />
                    </div>
                  </div>
                );
              }}
            </For>
            <Show when={player().hands.length > 10}>
              <Badge class="ml-1">+{player().hands.length - 10}</Badge>
            </Show>
          </div>
        </Show>
        <div class="flex items-center gap-1 shrink-0">
          <IssueBadge count={issueCount({ kind: "hands", who: props.who })} />
          <span
            class={[
              "gi-board-meta text-[11px] gi-tabular",
              player().hands.length >= gameState().config.maxHandsCount
                ? "font-semibold text-[var(--gi-editor-warning-text)]"
                : "font-medium text-[var(--gi-editor-text-secondary)]",
            ]}
          >
            {player().hands.length}/{gameState().config.maxHandsCount}
          </span>
        </div>
      </div>

      <div
        role="button"
        tabindex={0}
        aria-pressed={isSelected({ kind: "pile", who: props.who }) ? "true" : "false"}
        title={t("board.zoneDblClickAdd")}
        onClick={() => selectSection({ kind: "pile", who: props.who })}
        onDblClick={() =>
          openZonePicker(
            pileTarget(),
            { kind: "pile", who: props.who },
            player().pile.length >= gameState().config.maxPileCount,
          )
        }
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            selectSection({ kind: "pile", who: props.who });
          }
        }}
        onDragEnter={pileDrop.onDragEnter}
        onDragOver={pileDrop.onDragOver}
        onDragLeave={pileDrop.onDragLeave}
        onDrop={pileDrop.onDrop}
        class={[
          "gi-pile-dock relative shrink-0 flex items-center gap-2 rounded-[10px] border px-2.5 py-1 transition-all cursor-pointer",
          isSelected({ kind: "pile", who: props.who })
            ? "border-[var(--gi-editor-accent)] ring-1 ring-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)]"
            : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
          pileDrop.dropClass(),
        ]}
      >
        <Show
          when={topPileCard()}
          fallback={
            <div
              aria-hidden="true"
              class="gi-pile-thumb gi-zone-empty-slot aspect-[7/12] shrink-0 rounded-[4px]"
            />
          }
        >
          {(card) => (
            <div
              draggable="true"
              title={`${getDefinitionName(card().definition, locale())} · ${t("board.cardDragHint")}`}
              onDblClick={(e) => {
                e.stopPropagation();
                openModal(() => (
                  <DetailModal kind="entity" entityId={card().id} />
                ));
              }}
              onDragStart={(e) => {
                e.stopPropagation();
                if (e.dataTransfer) {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", String(card().id));
                }
                applyDragImage(e, e.currentTarget);
                setDragItem({
                  kind: "entity",
                  target: pileTarget(),
                  index: 0,
                  entityId: card().id,
                });
              }}
              onDragEnd={() => setDragItem(null)}
              class={[
                "gi-pile-thumb aspect-[7/12] shrink-0 rounded-[4px] cursor-grab active:cursor-grabbing",
                {
                  "gi-pile-top-stack": player().pile.length > 1,
                  "gi-dragging": isTopPileDragging(),
                },
              ]}
            >
              <div class="w-full h-full rounded-[4px] overflow-hidden">
                <img
                  src={getImageUrl(card().definition, "card")}
                  alt={getDefinitionName(card().definition, locale())}
                  draggable="false"
                  class="gi-card-face-img"
                />
              </div>
            </div>
          )}
        </Show>
        <div class="flex flex-col items-start gap-0.5 min-w-0">
          <div class="flex items-center gap-1">
            <span class="gi-board-zone-title text-[11px] font-semibold whitespace-nowrap">
              {t("pile")}
            </span>
            <IssueBadge count={issueCount({ kind: "pile", who: props.who })} />
          </div>
          <span
            class={[
              "gi-board-meta text-[11px] gi-tabular",
              player().pile.length >= gameState().config.maxPileCount
                ? "font-semibold text-[var(--gi-editor-warning-text)]"
                : "font-medium text-[var(--gi-editor-text-secondary)]",
            ]}
          >
            {player().pile.length}/{gameState().config.maxPileCount}
          </span>
        </div>
        <Show when={canDrawOne()}>
          <button
            type="button"
            data-no-drag
            title={t("board.quickDrawOneTitle")}
            onDblClick={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              const who = props.who;
              updateState((draft) => {
                drawTopCard(draft, who, 1);
              });
              notify(t("toast.drewCard", { who }), { undoable: true });
            }}
            class="gi-pile-draw-btn ml-0.5 px-1.5 py-0.5 rounded-[6px] bg-[var(--gi-editor-surface-elevated)] border border-[var(--gi-editor-border-strong)] text-[10px] font-semibold text-[var(--gi-editor-accent-text)] shadow-sm hover:bg-[var(--gi-editor-accent-soft)] cursor-pointer"
          >
            {t("board.quickDrawOne")}
          </button>
        </Show>
      </div>
    </div>
  );

  const battlefield = (
    <div class="gi-board-battlefield">
      <ZoneGridCard
        who={props.who}
        area="supports"
        title={t("supports")}
        items={player().supports}
        maxCount={gameState().config.maxSupportsCount}
        selected={isSelected({ kind: "supports", who: props.who })}
        issueCount={issueCount({ kind: "supports", who: props.who })}
        onSelect={() => selectSection({ kind: "supports", who: props.who })}
      />

      <div class="gi-board-center flex flex-col justify-between gap-2 min-w-0">
        <div class="gi-board-chars-grid">
          <For each={[0, 1, 2]}>
            {(index) => {
              const ch = () => player().characters[index] ?? null;
              const charSection = (): EditorSection => ({
                kind: "character",
                who: props.who,
                characterIndex: index,
              });
              return (
                <CharacterTile
                  who={props.who}
                  index={index}
                  mirrored={props.mirrored}
                  character={ch()}
                  isActive={Boolean(ch() && ch()?.id === player().activeCharacterId)}
                  isSelected={isSelected(charSection())}
                  issueCount={issueCount(charSection())}
                  canAcceptDrop={(item) =>
                    canDropDragItem(gameState(), item, {
                      kind: "character",
                      who: props.who,
                      characterIndex: index,
                    })
                  }
                  onDropItem={(item) => handleDropToCharacter(item, index)}
                  onClick={() => openChar(index)}
                  onDoubleClick={() => {
                    const target = ch();
                    if (!target) {
                      const who = props.who;
                      selectSection(charSection(), { openInspector: false });
                      openModal(() => (
                        <CatalogPickerModal
                          kind="character"
                          title={t("selectCharacter")}
                          onSelect={(def) =>
                            updateState((draft) => {
                              replaceCharacter(draft, who, index, def);
                            })
                          }
                        />
                      ));
                      return;
                    }
                    if (target.variables.alive !== 0) {
                      const who = props.who;
                      updateState((draft) => {
                        draft.players[who].activeCharacterId = target.id;
                      });
                    }
                    selectSection(charSection(), { openInspector: true });
                  }}
                />
              );
            }}
          </For>
        </div>

        <div
          role="button"
          tabindex={0}
          aria-pressed={
            isSelected({ kind: "combatStatuses", who: props.who })
              ? "true"
              : "false"
          }
          title={t("board.zoneDblClickAdd")}
          onClick={() =>
            selectSection({ kind: "combatStatuses", who: props.who })
          }
          onDblClick={() =>
            openZonePicker(combatTarget(), {
              kind: "combatStatuses",
              who: props.who,
            })
          }
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              selectSection({ kind: "combatStatuses", who: props.who });
            }
          }}
          onDragEnter={combatDrop.onDragEnter}
          onDragOver={combatDrop.onDragOver}
          onDragLeave={combatDrop.onDragLeave}
          onDrop={combatDrop.onDrop}
          class={[
            "gi-zone-shell px-2.5 py-1.5 rounded-[10px] border flex items-center justify-between gap-2 cursor-pointer transition-all",
            isSelected({ kind: "combatStatuses", who: props.who })
              ? "border-[var(--gi-editor-accent)] ring-1 ring-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)]"
              : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
            combatDrop.dropClass(),
          ]}
        >
          <span class="gi-board-zone-title text-[11px] font-semibold shrink-0">
            {t("combatStatuses")}
          </span>
          <div class="flex items-center gap-1 overflow-x-auto gi-editor-scroll">
            <Show
              when={player().combatStatuses.length > 0}
              fallback={
                <span
                  aria-hidden="true"
                  class="gi-status-icon gi-zone-empty-slot rounded-[5px] shrink-0"
                />
              }
            >
              <For each={player().combatStatuses.slice(0, 6)}>
                {(entity, idx) => {
                  const counter = () => getEntityCounterValue(entity);
                  const isDraggingSelf = () => {
                    const active = dragItem();
                    return Boolean(
                      active &&
                        active.kind === "entity" &&
                        active.entityId === entity.id,
                    );
                  };
                  const statusDrop = createInsertDropHandlers({
                    axis: "horizontal",
                    dragItem,
                    setDragItem,
                    canAccept: (item) => {
                      if (item.kind !== "entity") {
                        return false;
                      }
                      const dest = combatTarget();
                      if (isSameEntityListTarget(item.target, dest)) {
                        return item.index !== idx();
                      }
                      return canDropDragItem(gameState(), item, dest);
                    },
                    onDrop: (item, position) => {
                      if (item.kind !== "entity") {
                        return;
                      }
                      const dest = combatTarget();
                      const same = isSameEntityListTarget(item.target, dest);
                      const toIndex = computeInsertIndex(
                        item.index,
                        idx(),
                        position,
                        same,
                      );
                      updateState((draft) => {
                        moveEntity(draft, item.target, item.index, dest, toIndex);
                      });
                    },
                  });
                  return (
                    <div
                      draggable="true"
                      title={`${getDefinitionName(entity.definition, locale())} · ${t("board.cardDragHint")}`}
                      onDblClick={(e) => {
                        e.stopPropagation();
                        openModal(() => (
                          <DetailModal kind="entity" entityId={entity.id} />
                        ));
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
                          target: combatTarget(),
                          index: idx(),
                          entityId: entity.id,
                        });
                      }}
                      onDragEnd={() => setDragItem(null)}
                      onDragEnter={statusDrop.onDragEnter}
                      onDragOver={statusDrop.onDragOver}
                      onDragLeave={statusDrop.onDragLeave}
                      onDrop={statusDrop.onDrop}
                      class={[
                        "relative gi-status-icon gi-card-pop shrink-0 cursor-grab active:cursor-grabbing",
                        isDraggingSelf() ? "gi-dragging" : "",
                        statusDrop.insertClass(),
                      ]}
                    >
                      <div class="w-full h-full rounded-[5px] bg-black/25 overflow-hidden">
                        <img
                          src={getImageUrl(entity.definition, "icon")}
                          alt={getDefinitionName(entity.definition, locale())}
                          draggable="false"
                          class="w-full h-full object-contain"
                        />
                        <Show when={typeof counter() === "number"}>
                          <span class="gi-entity-counter">{counter()}</span>
                        </Show>
                      </div>
                    </div>
                  );
                }}
              </For>
              <Show when={player().combatStatuses.length > 6}>
                <Badge>+{player().combatStatuses.length - 6}</Badge>
              </Show>
            </Show>
          </div>
          <IssueBadge count={issueCount({ kind: "combatStatuses", who: props.who })} />
        </div>
      </div>

      <ZoneGridCard
        who={props.who}
        area="summons"
        title={t("summons")}
        items={player().summons}
        maxCount={gameState().config.maxSummonsCount}
        selected={isSelected({ kind: "summons", who: props.who })}
        issueCount={issueCount({ kind: "summons", who: props.who })}
        onSelect={() => selectSection({ kind: "summons", who: props.who })}
      />

      <button
        type="button"
        onClick={() => selectSection({ kind: "dice", who: props.who })}
        class={[
          "gi-dice-rail px-1.5 py-2 rounded-[11px] border flex flex-col items-center justify-between gap-1 cursor-pointer transition-all min-w-0",
          isSelected({ kind: "dice", who: props.who })
            ? "border-[var(--gi-editor-accent)] ring-1 ring-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)]"
            : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
        ]}
      >
        <div class="flex items-center gap-1 shrink-0">
          <span class="gi-board-zone-title text-[10px] font-semibold text-[var(--gi-editor-text-secondary)] whitespace-nowrap">
            {t("dice")}
          </span>
          <IssueBadge count={issueCount({ kind: "dice", who: props.who })} />
        </div>

        <Show
          when={sortedDice().length > 0}
          fallback={
            <div class="gi-dice-rail-list flex flex-col items-center justify-center gap-1.5 opacity-60">
              <For each={[0, 1, 2]}>
                {() => (
                  <span
                    aria-hidden="true"
                    class="gi-dice-empty-socket rounded-full"
                  />
                )}
              </For>
            </div>
          }
        >
          <div class="gi-dice-rail-list flex flex-col items-center justify-center">
            <For each={sortedDice().slice(0, 8)}>
              {(dice) => (
                <DiceIcon
                  type={dice}
                  class="gi-dice-strip-icon drop-shadow-xs shrink-0"
                />
              )}
            </For>
            <Show when={sortedDice().length > 8}>
              <span class="pt-1 text-[10px] font-semibold text-[var(--gi-editor-text-secondary)] gi-tabular">
                +{sortedDice().length - 8}
              </span>
            </Show>
          </div>
        </Show>

        <span
          class={[
            "gi-board-meta text-[10px] font-semibold gi-tabular shrink-0",
            player().dice.length >= gameState().config.maxDiceCount
              ? "text-[var(--gi-editor-warning-text)]"
              : "text-[var(--gi-editor-text-secondary)]",
          ]}
        >
          {player().dice.length}/{gameState().config.maxDiceCount}
        </span>
      </button>
    </div>
  );

  return (
    <div
      data-side={props.mirrored ? "opp" : "self"}
      data-current-turn={isCurrentTurn()}
      class="gi-player-panel"
    >
      {props.mirrored ? edgeDock : battlefield}
      {props.mirrored ? battlefield : edgeDock}
    </div>
  );
}

export function BoardCanvas(props: { issues: readonly ValidationIssue[] }) {
  const { gameState, updateState, selectedSection, selectSection, t } =
    useStateEditorContext();

  const issueCounts = createMemo(() => {
    const map = new Map<string, number>();
    props.issues.forEach((issue) => {
      if (!issue.section) {
        return;
      }
      const key = sectionKey(issue.section);
      map.set(key, (map.get(key) ?? 0) + 1);
    });
    return map;
  });

  const globalSelected = () =>
    isSameSection(selectedSection(), { kind: "global" });

  return (
    <div class="gi-board-inner gi-editor-scroll">
      <PlayerHalfBoard who={1} mirrored issueCounts={issueCounts()} />

      <div class="gi-global-divider">
        <div
          role="button"
          tabindex={0}
          aria-pressed={globalSelected() ? "true" : "false"}
          onClick={() => selectSection({ kind: "global" })}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              selectSection({ kind: "global" });
            }
          }}
          class={[
            "px-3.5 py-1 rounded-full border backdrop-blur-xl flex items-center gap-2 text-[12px] font-semibold transition-all cursor-pointer shadow-[var(--gi-editor-shadow)]",
            globalSelected()
              ? "border-[var(--gi-editor-accent)] ring-1 ring-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
              : "border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)]/90 hover:border-[var(--gi-editor-accent)]",
          ]}
        >
          <span class="gi-tabular">
            {t("roundBadge", { round: gameState().roundNumber })}
          </span>
          <span class="text-[var(--gi-editor-border-strong)]">·</span>
          <span>{getPhaseShortLabel(gameState().phase, t)}</span>
          <button
            type="button"
            title={t("board.flipTurnTitle")}
            onClick={(e) => {
              e.stopPropagation();
              updateState((draft) => {
                draft.currentTurn = draft.currentTurn === 0 ? 1 : 0;
              });
            }}
            class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full hover:bg-[var(--gi-editor-control-bg)] text-[11px] font-medium text-[var(--gi-editor-text-secondary)] transition cursor-pointer"
          >
            <span class="w-1.5 h-1.5 rounded-full bg-[var(--gi-editor-success)]" />
            <span>{t("playerShort", { who: gameState().currentTurn })}</span>
          </button>
          <IssueBadge count={issueCounts().get("global") ?? 0} />
        </div>
      </div>

      <PlayerHalfBoard who={0} issueCounts={issueCounts()} />
    </div>
  );
}

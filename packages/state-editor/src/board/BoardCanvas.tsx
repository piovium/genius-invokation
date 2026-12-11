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
import { getDefinitionName, getImageUrl } from "../state/catalog";
import { getPhaseShortLabel } from "../state/constants";
import { getEntityCounterValue, isSameSection, sectionKey } from "../state/ops";
import type { EditorSection, PlayerIndex, ValidationIssue } from "../state/types";
import { Badge, IssueBadge } from "../ui/Controls";
import { DiceIcon } from "../ui/DiceIcon";
import { CharacterTile } from "./CharacterTile";

function ZoneGridCard(props: {
  title: string;
  items: readonly EntityState[];
  maxCount: number;
  selected: boolean;
  issueCount: number;
  onSelect: () => void;
}) {
  const { locale, t } = useStateEditorContext();
  const visible = () => props.items.slice(0, 4);
  const emptyCount = () => Math.max(0, Math.min(4, props.maxCount) - visible().length);

  return (
    <button
      type="button"
      onClick={() => props.onSelect()}
      class={[
        "w-full h-full min-h-[92px] p-2 rounded-[12px] border text-left transition flex flex-col justify-between gap-1.5 cursor-pointer",
        props.selected
          ? "border-[var(--gi-editor-accent)] ring-2 ring-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] shadow-sm"
          : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
      ]}
    >
      <div class="flex items-center justify-between gap-1 w-full">
        <span class="text-[11px] font-semibold truncate">{props.title}</span>
        <div class="flex items-center gap-1 shrink-0">
          <IssueBadge count={props.issueCount} />
          <Badge class="text-[10px]">
            {props.items.length}/{props.maxCount}
          </Badge>
        </div>
      </div>

      <div class="gi-zone-entity-grid mx-auto w-full">
        <For each={visible()}>
          {(entity) => {
            const counter = () => getEntityCounterValue(entity);
            return (
              <div
                title={getDefinitionName(entity.definition, locale())}
                class="relative aspect-[7/10] rounded-[6px] overflow-hidden border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-elevated)]"
              >
                <img
                  src={getImageUrl(entity.definition, "card")}
                  alt={getDefinitionName(entity.definition, locale())}
                  draggable="false"
                  class="w-full h-full object-cover"
                />
                <Show when={typeof counter() === "number"}>
                  <span class="absolute right-0.5 bottom-0.5 min-w-4 h-4 px-1 rounded-full bg-black/85 border border-white/30 text-white text-[10px] font-bold flex items-center justify-center gi-tabular">
                    {counter()}
                  </span>
                </Show>
              </div>
            );
          }}
        </For>
        <For each={Array.from({ length: emptyCount() })}>
          {() => (
            <div
              aria-hidden="true"
              class="aspect-[7/10] rounded-[6px] border border-dashed border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] flex items-center justify-center text-[11px] text-[var(--gi-editor-text-tertiary)]"
            >
              +
            </div>
          )}
        </For>
      </div>

      <Show when={props.items.length > 4}>
        <div class="text-[10px] text-[var(--gi-editor-text-secondary)] text-center gi-tabular">
          {t("board.moreCount", { count: props.items.length - 4 })}
        </div>
      </Show>
    </button>
  );
}

function PlayerHalfBoard(props: {
  who: PlayerIndex;
  mirrored?: boolean;
  issueCounts: ReadonlyMap<string, number>;
}) {
  const { gameState, updateState, selectedSection, selectSection, locale, t } =
    useStateEditorContext();
  const player = () => gameState().players[props.who];
  const isCurrentTurn = () => gameState().currentTurn === props.who;
  const isSelected = (section: EditorSection) =>
    isSameSection(selectedSection(), section);
  const issueCount = (section: EditorSection) =>
    props.issueCounts.get(sectionKey(section)) ?? 0;

  const openChar = (characterIndex: number) => {
    const mobile =
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 959.98px)").matches;
    selectSection(
      { kind: "character", who: props.who, characterIndex },
      { openInspector: !mobile ? false : false },
    );
  };

  const edgeDock = (
    <div class="flex items-center gap-2 flex-wrap min-w-0">
      <div
        class={[
          "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 border transition shrink-0",
          isSelected({ kind: "playerInfo", who: props.who })
            ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
            : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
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
              "w-2.5 h-2.5 rounded-full transition",
              isCurrentTurn()
                ? "bg-[var(--gi-editor-success)] ring-2 ring-[var(--gi-editor-success-soft)]"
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
          "px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer transition",
          isSelected({ kind: "deckImport", who: props.who })
            ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
            : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)] text-[var(--gi-editor-text-secondary)]",
        ]}
      >
        {t("deck")}
      </button>

      <button
        type="button"
        onClick={() => selectSection({ kind: "hands", who: props.who })}
        class={[
          "flex-1 min-w-[140px] px-2.5 py-1 rounded-[10px] border flex items-center justify-between gap-2 cursor-pointer transition",
          isSelected({ kind: "hands", who: props.who })
            ? "border-[var(--gi-editor-accent)] ring-1 ring-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)]"
            : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
        ]}
      >
        <div class="flex items-center gap-1 overflow-x-auto gi-editor-scroll min-h-[28px]">
          <Show
            when={player().hands.length > 0}
            fallback={
              <span class="text-[11px] text-[var(--gi-editor-text-tertiary)]">
                {t("hands")} · 0
              </span>
            }
          >
            <For each={player().hands.slice(0, 8)}>
              {(card) => (
                <img
                  src={getImageUrl(card.definition, "card")}
                  alt={getDefinitionName(card.definition, locale())}
                  draggable="false"
                  class="gi-hand-thumb aspect-[7/12] rounded-[4px] object-cover border border-[var(--gi-editor-border)] shrink-0"
                />
              )}
            </For>
            <Show when={player().hands.length > 8}>
              <Badge>+{player().hands.length - 8}</Badge>
            </Show>
          </Show>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <IssueBadge count={issueCount({ kind: "hands", who: props.who })} />
          <Badge>
            {player().hands.length}/{gameState().config.maxHandsCount}
          </Badge>
        </div>
      </button>

      <button
        type="button"
        onClick={() => selectSection({ kind: "pile", who: props.who })}
        class={[
          "px-2.5 py-1 rounded-[10px] border flex items-center gap-1.5 cursor-pointer transition shrink-0",
          isSelected({ kind: "pile", who: props.who })
            ? "border-[var(--gi-editor-accent)] ring-1 ring-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)]"
            : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
        ]}
      >
        <span class="text-[11px] font-medium">{t("pile")}</span>
        <IssueBadge count={issueCount({ kind: "pile", who: props.who })} />
        <Badge>{player().pile.length}</Badge>
      </button>
    </div>
  );

  const battlefield = (
    <div class="gi-board-battlefield">
      <ZoneGridCard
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
                  onClick={() => openChar(index)}
                  onDoubleClick={() => {
                    const target = ch();
                    if (target && target.variables.alive !== 0) {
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

        <button
          type="button"
          onClick={() => selectSection({ kind: "combatStatuses", who: props.who })}
          class={[
            "px-2.5 py-1.5 rounded-[10px] border flex items-center justify-between gap-2 cursor-pointer transition",
            isSelected({ kind: "combatStatuses", who: props.who })
              ? "border-[var(--gi-editor-accent)] ring-1 ring-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)]"
              : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
          ]}
        >
          <span class="text-[11px] font-semibold shrink-0">
            {t("combatStatuses")}
          </span>
          <div class="flex items-center gap-1 overflow-x-auto gi-editor-scroll">
            <Show
              when={player().combatStatuses.length > 0}
              fallback={
                <span class="text-[11px] text-[var(--gi-editor-text-tertiary)]">
                  0
                </span>
              }
            >
              <For each={player().combatStatuses.slice(0, 6)}>
                {(entity) => (
                  <img
                    src={getImageUrl(entity.definition, "icon")}
                    alt={getDefinitionName(entity.definition, locale())}
                    draggable="false"
                    class="gi-status-icon rounded-[4px] object-contain border border-[var(--gi-editor-border)] bg-black/25 shrink-0"
                  />
                )}
              </For>
              <Show when={player().combatStatuses.length > 6}>
                <Badge>+{player().combatStatuses.length - 6}</Badge>
              </Show>
            </Show>
          </div>
          <IssueBadge count={issueCount({ kind: "combatStatuses", who: props.who })} />
        </button>
      </div>

      <ZoneGridCard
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
          "gi-dice-rail p-1.5 rounded-[12px] border flex flex-col items-center justify-between gap-1 cursor-pointer transition",
          isSelected({ kind: "dice", who: props.who })
            ? "border-[var(--gi-editor-accent)] ring-2 ring-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)]"
            : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
        ]}
      >
        <div class="gi-dice-rail-list flex flex-col items-center">
          <For each={player().dice.slice(0, 8)}>
            {(dice) => <DiceIcon type={dice} class="gi-dice-strip-icon shrink-0" />}
          </For>
          <Show when={player().dice.length === 0}>
            <span class="text-[11px] text-[var(--gi-editor-text-tertiary)] py-2">
              0
            </span>
          </Show>
        </div>
        <div class="flex items-center gap-0.5">
          <IssueBadge count={issueCount({ kind: "dice", who: props.who })} />
          <Badge class="text-[10px]">{player().dice.length}</Badge>
        </div>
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
  const { gameState, selectedSection, selectSection, t } =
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
        <button
          type="button"
          onClick={() => selectSection({ kind: "global" })}
          class={[
            "px-3.5 py-1 rounded-full border backdrop-blur-md flex items-center gap-2.5 text-[12px] font-semibold transition cursor-pointer shadow-sm",
            globalSelected()
              ? "border-[var(--gi-editor-accent)] ring-2 ring-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)]"
              : "border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)] hover:border-[var(--gi-editor-accent)]",
          ]}
        >
          <span class="gi-tabular">
            {t("roundBadge", { round: gameState().roundNumber })}
          </span>
          <span class="text-[var(--gi-editor-border-strong)]">·</span>
          <span>{getPhaseShortLabel(gameState().phase, t)}</span>
          <IssueBadge count={issueCounts().get("global") ?? 0} />
        </button>
      </div>

      <PlayerHalfBoard who={0} issueCounts={issueCounts()} />
    </div>
  );
}

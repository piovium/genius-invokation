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
import { useStateEditorContext } from "../context";
import {
  equipEntityWithConfirm,
  openCharacterPickerModal,
} from "../inspector/actions";
import {
  EDITABLE_PHASES,
  EDITABLE_PHASE_SET,
  getPhaseLabel,
} from "../state/constants";
import { getEntityList } from "../state/lookup";
import { drawTopCard, moveEntity, swapCharacters } from "../state/mutations";
import { canDropDragItem } from "../state/rules";
import { isSameSection, sectionKey } from "../state/section";
import type {
  EditablePhase,
  EditorDragItem,
  EditorSection,
  PlayerIndex,
  ValidationIssue,
} from "../state/types";
import { Badge, IssueBadge } from "../ui/Controls";
import { CharacterTile, createWheelStepper } from "./CharacterTile";
import {
  CombatStatusZoneCard,
  DiceRailCard,
  EntityGridZoneCard,
  HandsDockCard,
  PileStackCard,
} from "./ZoneCards";

function PlayerEdgeDock(props: {
  who: PlayerIndex;
  mirrored?: boolean;
  issueCounts: ReadonlyMap<string, number>;
}) {
  const {
    gameState,
    updateState,
    selectedSection,
    selectSection,
    notify,
    t,
  } = useStateEditorContext();
  const player = () => gameState().players[props.who];
  const isCurrentTurn = () => gameState().currentTurn === props.who;
  const isActive = (section: EditorSection) =>
    isSameSection(selectedSection(), section);
  const issueCount = (section: EditorSection) =>
    props.issueCounts.get(sectionKey(section)) ?? 0;

  const canDropToCollection = (
    item: EditorDragItem,
    area: "hands" | "pile",
  ) =>
    canDropDragItem(gameState(), item, {
      kind: "collection",
      who: props.who,
      area,
    });

  const canDrawOne = () =>
    player().pile.length > 0 &&
    player().hands.length < gameState().config.maxHandsCount;

  const playerInfoSelected = () => isActive({ kind: "playerInfo", who: props.who });

  return (
    <div class="gi-player-edge-dock flex items-center gap-2 min-w-0">
      <div
        class={[
          "gi-player-identity inline-flex items-center gap-1 rounded-full px-2 py-1 border transition-all shrink-0 min-w-0",
          playerInfoSelected()
            ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
            : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
        ]}
      >
        <button
          type="button"
          title={t("board.flipTurnTitle")}
          aria-label={t("board.flipTurnTitle")}
          onClick={(event) => {
            event.stopPropagation();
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
                ? "gi-turn-dot-active bg-[var(--gi-editor-success)]"
                : "bg-[var(--gi-editor-border-strong)]",
            ]}
          />
        </button>

        <button
          type="button"
          aria-pressed={playerInfoSelected() ? "true" : "false"}
          title={t("board.playerPillHint")}
          onClick={() => selectSection({ kind: "playerInfo", who: props.who })}
          class="gi-player-identity-btn inline-flex items-center gap-1.5 min-w-0 cursor-pointer text-left"
        >
          <span class="gi-board-player-title text-[12px] font-semibold text-[var(--gi-editor-text)] whitespace-nowrap">
            {t("playerLabel", { who: props.who })}
          </span>
          <span class="gi-board-meta text-[11px] font-normal text-[var(--gi-editor-text-tertiary)] whitespace-nowrap">
            {props.who === 0 ? t("selfSide") : t("opponentSide")}
          </span>
          <IssueBadge
            count={issueCount({ kind: "playerInfo", who: props.who })}
          />
          <Show when={player().declaredEnd}>
            <Badge tone="warning">{t("declaredEnd")}</Badge>
          </Show>
          <Show when={player().hasDefeated}>
            <Badge tone="danger">{t("hasDefeated")}</Badge>
          </Show>
          <Show when={player().legendUsed}>
            <Badge tone="special">{t("legendUsed")}</Badge>
          </Show>
          <Show when={player().roundSkillLog.size > 0}>
            <span class="text-[10px] text-[var(--gi-editor-text-tertiary)] gi-tabular whitespace-nowrap">
              {t("skillLogCount", { count: player().roundSkillLog.size })}
            </span>
          </Show>
        </button>
      </div>

      <HandsDockCard
        who={props.who}
        mirrored={props.mirrored}
        items={player().hands}
        max={gameState().config.maxHandsCount}
        issueCount={issueCount({ kind: "hands", who: props.who })}
        isSelected={isActive({ kind: "hands", who: props.who })}
        onClick={() => selectSection({ kind: "hands", who: props.who })}
        canAcceptDrop={(item) => canDropToCollection(item, "hands")}
        onDropItem={(item) => {
          if (item.kind === "entity") {
            const who = props.who;
            updateState((draft) => {
              moveEntity(draft, item.target, item.index, {
                kind: "collection",
                who,
                area: "hands",
              });
            });
          }
        }}
      />

      <PileStackCard
        who={props.who}
        items={player().pile}
        max={gameState().config.maxPileCount}
        issueCount={issueCount({ kind: "pile", who: props.who })}
        canDrawOne={canDrawOne()}
        onDrawOne={() => {
          const who = props.who;
          updateState((draft) => {
            drawTopCard(draft, who, 1);
          });
          notify(t("toast.drewCard", { who }));
        }}
        isSelected={isActive({ kind: "pile", who: props.who })}
        onClick={() => selectSection({ kind: "pile", who: props.who })}
        canAcceptDrop={(item) => canDropToCollection(item, "pile")}
        onDropItem={(item) => {
          if (item.kind === "entity") {
            const who = props.who;
            updateState((draft) => {
              moveEntity(draft, item.target, item.index, {
                kind: "collection",
                who,
                area: "pile",
              });
            });
          }
        }}
      />
    </div>
  );
}

function PlayerBattlefield(props: {
  who: PlayerIndex;
  mirrored?: boolean;
  issueCounts: ReadonlyMap<string, number>;
}) {
  const {
    gameState,
    updateState,
    openModal,
    locale,
    selectedSection,
    selectSection,
    t,
  } = useStateEditorContext();
  const player = () => gameState().players[props.who];
  const isActive = (section: EditorSection) =>
    isSameSection(selectedSection(), section);
  const issueCount = (section: EditorSection) =>
    props.issueCounts.get(sectionKey(section)) ?? 0;

  const canDropToCharacter = (item: EditorDragItem, characterIndex: number) =>
    canDropDragItem(gameState(), item, {
      kind: "character",
      who: props.who,
      characterIndex,
    });

  const handleDropToCharacter = (
    item: EditorDragItem,
    characterIndex: number,
  ) => {
    const who = props.who;
    if (item.kind === "character") {
      updateState((draft) =>
        swapCharacters(draft, who, item.index, characterIndex),
      );
      selectSection({ kind: "character", who, characterIndex });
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
      equipEntityWithConfirm(
        { gameState, updateState, openModal, locale, t },
        item.target,
        entity,
        item.index,
        who,
        targetCharacter.id,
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

  const canDropToArea = (
    item: EditorDragItem,
    area: "supports" | "summons" | "combatStatuses",
  ) =>
    canDropDragItem(gameState(), item, {
      kind: "area",
      who: props.who,
      area,
    });

  const handleDropToArea = (
    item: EditorDragItem,
    area: "supports" | "summons" | "combatStatuses",
  ) => {
    if (item.kind !== "entity") {
      return;
    }
    const who = props.who;
    updateState((draft) => {
      moveEntity(draft, item.target, item.index, {
        kind: "area",
        who,
        area,
      });
    });
  };

  const combatStatusCard = () => (
    <CombatStatusZoneCard
      who={props.who}
      items={player().combatStatuses}
      issueCount={issueCount({ kind: "combatStatuses", who: props.who })}
      isSelected={isActive({ kind: "combatStatuses", who: props.who })}
      onClick={() => selectSection({ kind: "combatStatuses", who: props.who })}
      canAcceptDrop={(item) => canDropToArea(item, "combatStatuses")}
      onDropItem={(item) => handleDropToArea(item, "combatStatuses")}
    />
  );

  const charactersGrid = () => (
    <div class="gi-board-chars-grid">
      <For each={[0, 1, 2]}>
        {(characterIndex) => {
          const character = () => player().characters[characterIndex] ?? null;
          return (
            <CharacterTile
              who={props.who}
              index={characterIndex}
              mirrored={props.mirrored}
              character={character()}
              isActive={Boolean(
                character() && player().activeCharacterId === character()?.id,
              )}
              issueCount={issueCount({
                kind: "character",
                who: props.who,
                characterIndex,
              })}
              isSelected={isActive({
                kind: "character",
                who: props.who,
                characterIndex,
              })}
              onClick={() => {
                const section = {
                  kind: "character",
                  who: props.who,
                  characterIndex,
                } as const;
                selectSection(section, {
                  openInspector: isSameSection(selectedSection(), section),
                });
              }}
              onDoubleClick={() => {
                const current = character();
                const who = props.who;
                if (!current) {
                  openCharacterPickerModal(
                    { gameState, updateState, openModal },
                    who,
                    characterIndex,
                    "replace",
                  );
                  return;
                }
                if (
                  current.variables.alive !== 0 &&
                  player().activeCharacterId !== current.id
                ) {
                  updateState((draft) => {
                    draft.players[who].activeCharacterId = current.id;
                  });
                }
              }}
              canAcceptDrop={(item) => canDropToCharacter(item, characterIndex)}
              onDropItem={(item) => handleDropToCharacter(item, characterIndex)}
            />
          );
        }}
      </For>
    </div>
  );

  return (
    <div
      class={[
        "gi-board-battlefield min-h-0 flex-1",
        props.mirrored ? "gi-board-battlefield-mirrored" : "",
      ]}
    >
      <div class="gi-board-supports min-w-0 min-h-0">
        <EntityGridZoneCard
          who={props.who}
          area="supports"
          title={t("supports")}
          items={player().supports}
          max={gameState().config.maxSupportsCount}
          issueCount={issueCount({ kind: "supports", who: props.who })}
          isSelected={isActive({ kind: "supports", who: props.who })}
          onClick={() => selectSection({ kind: "supports", who: props.who })}
          canAcceptDrop={(item) => canDropToArea(item, "supports")}
          onDropItem={(item) => handleDropToArea(item, "supports")}
        />
      </div>

      <div class="gi-board-center flex flex-col justify-between gap-1.5 min-w-0 min-h-0">
        <Show
          when={props.mirrored}
          fallback={
            <>
              {combatStatusCard()}
              {charactersGrid()}
            </>
          }
        >
          {charactersGrid()}
          {combatStatusCard()}
        </Show>
      </div>

      <div class="gi-board-summons min-w-0 min-h-0">
        <EntityGridZoneCard
          who={props.who}
          area="summons"
          title={t("summons")}
          items={player().summons}
          max={gameState().config.maxSummonsCount}
          issueCount={issueCount({ kind: "summons", who: props.who })}
          isSelected={isActive({ kind: "summons", who: props.who })}
          onClick={() => selectSection({ kind: "summons", who: props.who })}
          canAcceptDrop={(item) => canDropToArea(item, "summons")}
          onDropItem={(item) => handleDropToArea(item, "summons")}
        />
      </div>

      <div class="gi-board-dice min-w-0 min-h-0 flex">
        <DiceRailCard
          dice={player().dice}
          max={gameState().config.maxDiceCount}
          issueCount={issueCount({ kind: "dice", who: props.who })}
          isSelected={isActive({ kind: "dice", who: props.who })}
          onClick={() => selectSection({ kind: "dice", who: props.who })}
        />
      </div>
    </div>
  );
}

function PlayerBoardPanel(props: {
  who: PlayerIndex;
  mirrored?: boolean;
  issueCounts: ReadonlyMap<string, number>;
}) {
  const { gameState } = useStateEditorContext();
  const isCurrentTurn = () => gameState().currentTurn === props.who;

  return (
    <div
      class="gi-player-panel min-h-0"
      data-side={props.who === 0 ? "self" : "opp"}
      data-current-turn={isCurrentTurn() ? "true" : "false"}
    >
      <Show
        when={props.mirrored}
        fallback={
          <>
            <PlayerBattlefield
              who={props.who}
              issueCounts={props.issueCounts}
            />
            <PlayerEdgeDock
              who={props.who}
              issueCounts={props.issueCounts}
            />
          </>
        }
      >
        <PlayerEdgeDock
          who={props.who}
          mirrored
          issueCounts={props.issueCounts}
        />
        <PlayerBattlefield
          who={props.who}
          mirrored
          issueCounts={props.issueCounts}
        />
      </Show>
    </div>
  );
}

export function BoardCanvas(props: { issues: readonly ValidationIssue[] }) {
  const { gameState, updateState, selectedSection, selectSection, t } =
    useStateEditorContext();
  const globalSelected = () => selectedSection().kind === "global";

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

  const minRound = () =>
    gameState().phase === "initHands" || gameState().phase === "initActives"
      ? 0
      : 1;
  const maxRound = () => Math.max(1, gameState().config.maxRoundsCount - 1);

  const adjustRound = (delta: number, coalesce = false) => {
    const floor = minRound();
    const ceiling = maxRound();
    updateState(
      (draft) => {
        const next = Math.min(ceiling, Math.max(floor, draft.roundNumber + delta));
        if (next === draft.roundNumber) {
          return false;
        }
        draft.roundNumber = next;
      },
      coalesce ? { coalesceKey: "global:round" } : undefined,
    );
  };

  const onRoundWheel = createWheelStepper((delta) => adjustRound(delta, true));

  const cyclePhase = (reverse = false) => {
    const current = gameState().phase;
    const idx = EDITABLE_PHASE_SET.has(current)
      ? EDITABLE_PHASES.indexOf(current as EditablePhase)
      : -1;
    const nextIndex = reverse
      ? (idx <= 0 ? EDITABLE_PHASES.length - 1 : idx - 1)
      : (idx + 1) % EDITABLE_PHASES.length;
    const nextPhase = EDITABLE_PHASES[nextIndex];
    updateState((draft) => {
      draft.phase = nextPhase;
    });
  };

  return (
    <div class="gi-board-inner">
      <PlayerBoardPanel who={1} mirrored issueCounts={issueCounts()} />

      <div class="gi-global-divider">
        <div
          class={[
            "gi-global-bar inline-flex flex-wrap items-center justify-center gap-1 rounded-full border px-2.5 py-0.5 shadow-[var(--gi-editor-shadow)] transition-all",
            globalSelected()
              ? "gi-global-bar-selected border-[var(--gi-editor-accent)] ring-1 ring-[var(--gi-editor-accent)]"
              : "border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-surface-elevated)]/92",
          ]}
        >
          <button
            type="button"
            aria-pressed={globalSelected() ? "true" : "false"}
            onClick={() => selectSection({ kind: "global" })}
            class="inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-[12px] font-semibold text-[var(--gi-editor-text)] hover:bg-[var(--gi-editor-zone-hover)] transition-colors cursor-pointer"
          >
            <span class="gi-board-player-title whitespace-nowrap">
              {t("globalTitle")}
            </span>
            <IssueBadge count={issueCounts().get("global") ?? 0} />
          </button>

          <span
            aria-hidden="true"
            class="h-3.5 w-px bg-[var(--gi-editor-separator)]"
          />

          <div
            title={t("board.roundScrollHint")}
            onWheel={onRoundWheel}
            class="gi-round-capsule inline-flex items-center rounded-full px-1 py-0.5 hover:bg-[var(--gi-editor-zone-hover)] transition-colors gi-tabular"
          >
            <button
              type="button"
              aria-label={t("decrease")}
              disabled={gameState().roundNumber <= minRound()}
              onClick={() => adjustRound(-1)}
              class="gi-round-step text-[11px] font-semibold text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => selectSection({ kind: "global" })}
              class="px-1.5 py-0.5 text-[11px] font-medium text-[var(--gi-editor-text)] whitespace-nowrap cursor-pointer"
            >
              {t("roundBadge", { round: gameState().roundNumber })}
            </button>
            <button
              type="button"
              aria-label={t("increase")}
              disabled={gameState().roundNumber >= maxRound()}
              onClick={() => adjustRound(1)}
              class="gi-round-step text-[11px] font-semibold text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              +
            </button>
          </div>

          <span
            aria-hidden="true"
            class="h-3.5 w-px bg-[var(--gi-editor-separator)]"
          />

          <button
            type="button"
            title={t("board.cyclePhaseTitle")}
            onClick={(event) => cyclePhase(event.shiftKey)}
            class="px-2 py-1 rounded-full text-[11px] font-medium text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-zone-hover)] hover:text-[var(--gi-editor-text)] cursor-pointer transition-colors"
          >
            {getPhaseLabel(gameState().phase, t)}
          </button>

          <span
            aria-hidden="true"
            class="h-3.5 w-px bg-[var(--gi-editor-separator)]"
          />

          <button
            type="button"
            title={t("board.flipTurnTitle")}
            onClick={() =>
              updateState((draft) => {
                draft.currentTurn = draft.currentTurn === 0 ? 1 : 0;
              })
            }
            class="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-zone-hover)] hover:text-[var(--gi-editor-text)] cursor-pointer transition-colors"
          >
            <span
              aria-hidden="true"
              class="text-[9px] text-[var(--gi-editor-success-text)]"
            >
              {gameState().currentTurn === 1 ? "▲" : "▼"}
            </span>
            <span>
              {t("currentTurnSummary", { who: gameState().currentTurn })}
            </span>
          </button>
        </div>
      </div>

      <PlayerBoardPanel who={0} issueCounts={issueCounts()} />
    </div>
  );
}

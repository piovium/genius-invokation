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

import { For, Show } from "solid-js";
import { useStateEditorContext } from "../context";
import { CharacterPickerModal } from "../inspector/modals/CharacterPickerModal";
import { getDefinitionName } from "../state/catalog";
import {
  EDITABLE_PHASES,
  EDITABLE_PHASE_SET,
  getPhaseLabel,
} from "../state/constants";
import { getEntityList } from "../state/lookup";
import {
  drawTopCard,
  equipEntityToCharacter,
  moveEntity,
  replaceCharacter,
  swapCharacters,
} from "../state/mutations";
import {
  canDropDragItem,
  findExistingCategoryConflict,
} from "../state/rules";
import type {
  EditorDragItem,
  EditorSection,
  PlayerIndex,
  ValidationIssue,
} from "../state/types";
import { Badge, IssueBadge } from "../ui/Controls";
import { ConfirmModal } from "../ui/Modal";
import { CharacterTile } from "./CharacterTile";
import {
  CombatStatusZoneCard,
  DiceStripCard,
  EntityGridZoneCard,
  HandsZoneCard,
  PileZoneCard,
} from "./ZoneCards";

function isSameSection(a: EditorSection, b: EditorSection): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (a.kind === "global") {
    return true;
  }
  if (a.kind === "character" && b.kind === "character") {
    return a.who === b.who && a.characterIndex === b.characterIndex;
  }
  return "who" in b && a.who === b.who;
}

function countSectionIssues(
  issues: readonly ValidationIssue[],
  section: EditorSection,
): number {
  return issues.filter(
    (issue) => issue.section && isSameSection(issue.section, section),
  ).length;
}

function PlayerHeaderBar(props: {
  who: PlayerIndex;
  issues: readonly ValidationIssue[];
}) {
  const { gameState, selectedSection, selectSection, t } =
    useStateEditorContext();
  const player = () => gameState().players[props.who];
  const isCurrentTurn = () => gameState().currentTurn === props.who;
  const isActive = (section: EditorSection) =>
    isSameSection(selectedSection(), section);

  return (
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-1.5 min-w-0">
        <span class="gi-board-title text-[13px] font-semibold text-[var(--gi-editor-text)] px-1">
          {t("playerLabel", { who: props.who })}
          <span class="gi-board-meta ml-1 text-[11px] font-normal text-[var(--gi-editor-text-tertiary)]">
            {props.who === 0 ? t("selfSide") : t("opponentSide")}
          </span>
        </span>
        <Show when={isCurrentTurn()}>
          <Badge tone="success">{t("currentTurnBadge")}</Badge>
        </Show>

        <button
          type="button"
          aria-pressed={
            isActive({ kind: "playerInfo", who: props.who }) ? "true" : "false"
          }
          onClick={() =>
            selectSection({ kind: "playerInfo", who: props.who })
          }
          class={[
            "inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[12px] font-medium transition-all cursor-pointer",
            isActive({ kind: "playerInfo", who: props.who })
              ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)] text-[var(--gi-editor-accent-text)]"
              : "border-transparent bg-[var(--gi-editor-zone-bg)] text-[var(--gi-editor-text)] hover:bg-[var(--gi-editor-zone-hover)]",
          ]}
        >
          <span>{t("playerInfoButton")}</span>
          <IssueBadge
            count={countSectionIssues(props.issues, {
              kind: "playerInfo",
              who: props.who,
            })}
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
            <span class="text-[11px] text-[var(--gi-editor-text-tertiary)] gi-tabular">
              {t("skillLogCount", { count: player().roundSkillLog.size })}
            </span>
          </Show>
        </button>

        <button
          type="button"
          aria-pressed={
            isActive({ kind: "deckImport", who: props.who }) ? "true" : "false"
          }
          onClick={() =>
            selectSection({ kind: "deckImport", who: props.who })
          }
          class={[
            "inline-flex items-center rounded-[8px] border px-2.5 py-1 text-[12px] font-medium transition-all cursor-pointer",
            isActive({ kind: "deckImport", who: props.who })
              ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)] text-[var(--gi-editor-accent-text)]"
              : "border-transparent bg-[var(--gi-editor-zone-bg)] text-[var(--gi-editor-text)] hover:bg-[var(--gi-editor-zone-hover)]",
          ]}
        >
          {t("deckImportButton")}
        </button>
      </div>

      <DiceStripCard
        dice={player().dice}
        max={gameState().config.maxDiceCount}
        issueCount={countSectionIssues(props.issues, {
          kind: "dice",
          who: props.who,
        })}
        isSelected={isActive({ kind: "dice", who: props.who })}
        onClick={() => selectSection({ kind: "dice", who: props.who })}
      />
    </div>
  );
}

function PlayerBattlefield(props: {
  who: PlayerIndex;
  mirrored?: boolean;
  issues: readonly ValidationIssue[];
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
    if (
      !canDropDragItem(gameState(), item, {
        kind: "character",
        who,
        characterIndex,
      })
    ) {
      return;
    }
    if (item.kind === "character") {
      updateState((draft) => {
        swapCharacters(draft, who, item.index, characterIndex);
      });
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
      const conflict = findExistingCategoryConflict(
        targetCharacter.entities,
        entity.definition,
      );
      if (conflict) {
        const existing = targetCharacter.entities[conflict.index];
        openModal(() => (
          <ConfirmModal
            title={t("overwriteEquipTitle")}
            message={t("overwriteEquipMessage", {
              name: existing
                ? getDefinitionName(existing.definition, locale())
                : "",
            })}
            confirmText={t("confirmOverride")}
            onConfirm={() => {
              updateState((draft) => {
                const liveIndex =
                  getEntityList(draft, item.target)?.findIndex(
                    (entry) => entry.id === entity.id,
                  ) ?? -1;
                if (liveIndex !== -1) {
                  equipEntityToCharacter(
                    draft,
                    item.target,
                    liveIndex,
                    who,
                    characterIndex,
                    true,
                  );
                }
              });
            }}
          />
        ));
        return;
      }
      updateState((draft) => {
        equipEntityToCharacter(
          draft,
          item.target,
          item.index,
          who,
          characterIndex,
          false,
        );
      });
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
    area: "supports" | "summons",
  ) =>
    canDropDragItem(gameState(), item, {
      kind: "area",
      who: props.who,
      area,
    });

  return (
    <div
      class={[
        "gi-board-battlefield",
        props.mirrored ? "gi-board-battlefield-mirrored" : "",
      ]}
    >
      <div class="gi-board-supports min-w-0">
        <EntityGridZoneCard
          who={props.who}
          area="supports"
          title={t("supports")}
          items={player().supports}
          max={gameState().config.maxSupportsCount}
          issueCount={countSectionIssues(props.issues, {
            kind: "supports",
            who: props.who,
          })}
          isSelected={isActive({ kind: "supports", who: props.who })}
          onClick={() => selectSection({ kind: "supports", who: props.who })}
          canAcceptDrop={(item) => canDropToArea(item, "supports")}
          onDropItem={(item) => {
            if (item.kind === "entity") {
              const who = props.who;
              updateState((draft) => {
                moveEntity(draft, item.target, item.index, {
                  kind: "area",
                  who,
                  area: "supports",
                });
              });
            }
          }}
        />
      </div>

      <div class="gi-board-center flex flex-col gap-2 min-w-0">
        <div class="gi-board-chars-grid">
          <For each={[0, 1, 2]}>
            {(characterIndex) => {
              const character = () =>
                player().characters[characterIndex] ?? null;
              return (
                <CharacterTile
                  who={props.who}
                  index={characterIndex}
                  character={character()}
                  isActive={Boolean(
                    character() &&
                      player().activeCharacterId === character()?.id,
                  )}
                  issueCount={countSectionIssues(props.issues, {
                    kind: "character",
                    who: props.who,
                    characterIndex,
                  })}
                  isSelected={isActive({
                    kind: "character",
                    who: props.who,
                    characterIndex,
                  })}
                  onClick={() =>
                    selectSection({
                      kind: "character",
                      who: props.who,
                      characterIndex,
                    })
                  }
                  onDoubleClick={() => {
                    const current = character();
                    const who = props.who;
                    if (!current) {
                      const existingIds = new Set(
                        player()
                          .characters.map((item) => item?.definition.id)
                          .filter(
                            (id): id is number => typeof id === "number",
                          ),
                      );
                      openModal(() => (
                        <CharacterPickerModal
                          excludedDefinitionIds={existingIds}
                          onSelect={(definition) => {
                            updateState((draft) => {
                              replaceCharacter(
                                draft,
                                who,
                                characterIndex,
                                definition,
                              );
                            });
                          }}
                        />
                      ));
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
                  canAcceptDrop={(item) =>
                    canDropToCharacter(item, characterIndex)
                  }
                  onDropItem={(item) =>
                    handleDropToCharacter(item, characterIndex)
                  }
                />
              );
            }}
          </For>
        </div>

        <CombatStatusZoneCard
          items={player().combatStatuses}
          issueCount={countSectionIssues(props.issues, {
            kind: "combatStatuses",
            who: props.who,
          })}
          isSelected={isActive({ kind: "combatStatuses", who: props.who })}
          onClick={() =>
            selectSection({ kind: "combatStatuses", who: props.who })
          }
        />
      </div>

      <div class="gi-board-summons min-w-0">
        <EntityGridZoneCard
          who={props.who}
          area="summons"
          title={t("summons")}
          items={player().summons}
          max={gameState().config.maxSummonsCount}
          issueCount={countSectionIssues(props.issues, {
            kind: "summons",
            who: props.who,
          })}
          isSelected={isActive({ kind: "summons", who: props.who })}
          onClick={() => selectSection({ kind: "summons", who: props.who })}
          canAcceptDrop={(item) => canDropToArea(item, "summons")}
          onDropItem={(item) => {
            if (item.kind === "entity") {
              const who = props.who;
              updateState((draft) => {
                moveEntity(draft, item.target, item.index, {
                  kind: "area",
                  who,
                  area: "summons",
                });
              });
            }
          }}
        />
      </div>
    </div>
  );
}

function PlayerCardsRow(props: {
  who: PlayerIndex;
  issues: readonly ValidationIssue[];
}) {
  const { gameState, updateState, selectedSection, selectSection, notify, t } =
    useStateEditorContext();
  const player = () => gameState().players[props.who];
  const isActive = (section: EditorSection) =>
    isSameSection(selectedSection(), section);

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

  return (
    <div class="gi-board-cards-row">
      <PileZoneCard
        who={props.who}
        items={player().pile}
        max={gameState().config.maxPileCount}
        issueCount={countSectionIssues(props.issues, {
          kind: "pile",
          who: props.who,
        })}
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
      <HandsZoneCard
        who={props.who}
        items={player().hands}
        max={gameState().config.maxHandsCount}
        issueCount={countSectionIssues(props.issues, {
          kind: "hands",
          who: props.who,
        })}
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
    </div>
  );
}

function PlayerBoardPanel(props: {
  who: PlayerIndex;
  mirrored?: boolean;
  issues: readonly ValidationIssue[];
}) {
  return (
    <div class="gi-player-panel">
      <Show
        when={props.mirrored}
        fallback={
          <>
            <PlayerBattlefield who={props.who} issues={props.issues} />
            <PlayerCardsRow who={props.who} issues={props.issues} />
            <PlayerHeaderBar who={props.who} issues={props.issues} />
          </>
        }
      >
        <PlayerHeaderBar who={props.who} issues={props.issues} />
        <PlayerCardsRow who={props.who} issues={props.issues} />
        <PlayerBattlefield who={props.who} mirrored issues={props.issues} />
      </Show>
    </div>
  );
}

export function BoardCanvas(props: { issues: readonly ValidationIssue[] }) {
  const { gameState, updateState, selectedSection, selectSection, t } =
    useStateEditorContext();
  const globalSelected = () => selectedSection().kind === "global";

  const maxRound = () => Math.max(1, gameState().config.maxRoundsCount - 1);

  const cyclePhase = () => {
    const current = gameState().phase;
    const idx = EDITABLE_PHASE_SET.has(current)
      ? EDITABLE_PHASES.indexOf(current as (typeof EDITABLE_PHASES)[number])
      : -1;
    const nextPhase = EDITABLE_PHASES[(idx + 1) % EDITABLE_PHASES.length];
    updateState((draft) => {
      draft.phase = nextPhase;
    });
  };

  return (
    <div class="gi-board-inner">
      <PlayerBoardPanel who={1} mirrored issues={props.issues} />

      <div
        role="button"
        tabindex={0}
        aria-pressed={globalSelected() ? "true" : "false"}
        onClick={() => selectSection({ kind: "global" })}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) {
            return;
          }
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            selectSection({ kind: "global" });
          }
        }}
        class={[
          "gi-global-bar w-full flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border px-3.5 py-2 text-left transition-all cursor-pointer",
          globalSelected()
            ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
            : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] hover:border-[var(--gi-editor-border-strong)]",
        ]}
      >
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="gi-board-title text-[13px] font-semibold text-[var(--gi-editor-text)]">
            {t("globalTitle")}
          </span>
          <IssueBadge
            count={countSectionIssues(props.issues, { kind: "global" })}
          />
        </div>

        <div class="flex flex-wrap items-center gap-1.5 gi-tabular">
          <div class="inline-flex items-center rounded-[7px] bg-[var(--gi-editor-zone-bg)] border border-[var(--gi-editor-border)] overflow-hidden">
            <button
              type="button"
              aria-label={t("decrease")}
              disabled={gameState().roundNumber <= 1}
              onClick={(event) => {
                event.stopPropagation();
                updateState((draft) => {
                  draft.roundNumber = Math.max(1, draft.roundNumber - 1);
                });
              }}
              class="px-1.5 py-0.5 text-[11px] font-semibold text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-zone-hover)] hover:text-[var(--gi-editor-text)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
            >
              −
            </button>
            <span class="px-1.5 py-0.5 text-[11px] font-medium text-[var(--gi-editor-text)] whitespace-nowrap">
              {t("roundBadge", { round: gameState().roundNumber })}
            </span>
            <button
              type="button"
              aria-label={t("increase")}
              disabled={gameState().roundNumber >= maxRound()}
              onClick={(event) => {
                event.stopPropagation();
                updateState((draft) => {
                  draft.roundNumber = Math.min(
                    maxRound(),
                    draft.roundNumber + 1,
                  );
                });
              }}
              class="px-1.5 py-0.5 text-[11px] font-semibold text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-zone-hover)] hover:text-[var(--gi-editor-text)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition"
            >
              +
            </button>
          </div>

          <button
            type="button"
            title={t("board.cyclePhaseTitle")}
            onClick={(event) => {
              event.stopPropagation();
              cyclePhase();
            }}
            class="px-2 py-0.5 rounded-[7px] bg-[var(--gi-editor-zone-bg)] border border-[var(--gi-editor-border)] text-[11px] font-medium text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-zone-hover)] hover:text-[var(--gi-editor-text)] cursor-pointer transition"
          >
            {getPhaseLabel(gameState().phase, t)}
          </button>

          <button
            type="button"
            title={t("board.flipTurnTitle")}
            onClick={(event) => {
              event.stopPropagation();
              updateState((draft) => {
                draft.currentTurn = draft.currentTurn === 0 ? 1 : 0;
              });
            }}
            class="px-2 py-0.5 rounded-[7px] bg-[var(--gi-editor-zone-bg)] border border-[var(--gi-editor-border)] text-[11px] font-medium text-[var(--gi-editor-text-secondary)] hover:bg-[var(--gi-editor-zone-hover)] hover:text-[var(--gi-editor-text)] cursor-pointer transition"
          >
            {t("currentTurnSummary", { who: gameState().currentTurn })} ⇄
          </button>
        </div>
      </div>

      <PlayerBoardPanel who={0} issues={props.issues} />
    </div>
  );
}

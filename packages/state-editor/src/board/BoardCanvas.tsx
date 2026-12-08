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
import { isShallowEqual } from "remeda";
import { useStateEditorContext } from "../context";
import {
  equipHandCardWithConfirm,
  openCharacterPickerModal,
} from "../inspector/actions";
import { getPhaseLabel } from "../state/constants";
import { getPlayer, isCharacterDefeated } from "../state/lookup";
import { canEquipToCharacter } from "../state/rules";
import type {
  EditorDragItem,
  EditorSection,
  PlayerIndex,
} from "../state/types";
import { Badge } from "../ui/Controls";
import { CharacterTile } from "./CharacterTile";
import {
  CombatStatusZoneCard,
  DiceStripCard,
  EntityGridZoneCard,
  HandsZoneCard,
  PileZoneCard,
} from "./ZoneCards";

function PlayerHeaderBar(props: { who: PlayerIndex }) {
  const { gameState, selectedSection, setSelectedSection, t } =
    useStateEditorContext();
  const player = () => getPlayer(gameState(), props.who);
  const isCurrentTurn = () => gameState().currentTurn === props.who;
  const isActive = (section: EditorSection) =>
    isShallowEqual(selectedSection(), section);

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
            setSelectedSection({ kind: "playerInfo", who: props.who })
          }
          class={[
            "inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-[12px] font-medium transition-all cursor-pointer",
            isActive({ kind: "playerInfo", who: props.who })
              ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)] text-[var(--gi-editor-accent-text)]"
              : "border-transparent bg-[var(--gi-editor-zone-bg)] text-[var(--gi-editor-text)] hover:bg-[var(--gi-editor-zone-hover)]",
          ]}
        >
          <span>{t("playerInfoButton")}</span>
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
            setSelectedSection({ kind: "deckImport", who: props.who })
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
        isSelected={isActive({ kind: "dice", who: props.who })}
        onClick={() => setSelectedSection({ kind: "dice", who: props.who })}
      />
    </div>
  );
}

function PlayerBoardPanel(props: { who: PlayerIndex; mirrored?: boolean }) {
  const {
    gameState,
    dispatch,
    openModal,
    locale,
    selectedSection,
    setSelectedSection,
    t,
  } = useStateEditorContext();
  const player = () => getPlayer(gameState(), props.who);
  const isActive = (section: EditorSection) =>
    isShallowEqual(selectedSection(), section);

  const canDropToCharacter = (
    item: EditorDragItem,
    characterIndex: number,
  ): boolean => {
    if (item.kind === "character") {
      return item.who === props.who && item.index !== characterIndex;
    }
    if (
      item.kind === "entity" &&
      item.target.kind === "collection" &&
      item.target.who === props.who &&
      item.target.area === "hands"
    ) {
      const targetCharacter = player().characters[characterIndex];
      const card = player().hands[item.index];
      return Boolean(
        targetCharacter &&
          card &&
          card.definition.type === "equipment" &&
          canEquipToCharacter(card, targetCharacter).ok,
      );
    }
    return false;
  };

  const handleDropToCharacter = (
    item: EditorDragItem,
    characterIndex: number,
  ) => {
    const who = props.who;
    if (item.kind === "character") {
      dispatch({
        type: "moveCharacter",
        who,
        index: item.index,
        delta: characterIndex - item.index,
      });
      setSelectedSection({ kind: "character", who, characterIndex });
      return;
    }
    if (
      item.kind !== "entity" ||
      item.target.kind !== "collection" ||
      item.target.area !== "hands"
    ) {
      return;
    }
    const targetCharacter = player().characters[characterIndex];
    const card = player().hands[item.index];
    if (
      !targetCharacter ||
      !card ||
      card.definition.type !== "equipment" ||
      !canEquipToCharacter(card, targetCharacter).ok
    ) {
      return;
    }
    equipHandCardWithConfirm(
      { gameState, dispatch, openModal, locale, t },
      who,
      card,
      item.index,
      targetCharacter.id,
    );
  };

  const canDropToSupports = (item: EditorDragItem) => {
    if (
      item.kind !== "entity" ||
      item.target.kind !== "collection" ||
      item.target.who !== props.who ||
      item.target.area !== "hands"
    ) {
      return false;
    }
    if (player().supports.length >= gameState().config.maxSupportsCount) {
      return false;
    }
    return player().hands[item.index]?.definition.type === "support";
  };

  const canDropToHands = (item: EditorDragItem) => {
    if (item.kind !== "entity") {
      return false;
    }
    if (player().hands.length >= gameState().config.maxHandsCount) {
      return false;
    }
    return (
      (item.target.kind === "collection" &&
        item.target.who === props.who &&
        item.target.area === "pile") ||
      (item.target.kind === "area" &&
        item.target.who === props.who &&
        item.target.area === "supports")
    );
  };

  const canDropToPile = (item: EditorDragItem) =>
    item.kind === "entity" &&
    item.target.kind === "collection" &&
    item.target.who === props.who &&
    item.target.area === "hands" &&
    player().pile.length < gameState().config.maxPileCount;

  const battlefield = () => (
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
          isSelected={isActive({ kind: "supports", who: props.who })}
          onClick={() =>
            setSelectedSection({ kind: "supports", who: props.who })
          }
          canAcceptDrop={canDropToSupports}
          onDropItem={(item) => {
            if (item.kind === "entity") {
              dispatch({
                type: "transferEntity",
                from: item.target,
                to: { kind: "area", who: props.who, area: "supports" },
                index: item.index,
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
                  isSelected={isActive({
                    kind: "character",
                    who: props.who,
                    characterIndex,
                  })}
                  onClick={() =>
                    setSelectedSection({
                      kind: "character",
                      who: props.who,
                      characterIndex,
                    })
                  }
                  onDoubleClick={() => {
                    const current = character();
                    if (!current) {
                      openCharacterPickerModal(
                        { gameState, dispatch, openModal },
                        props.who,
                        characterIndex,
                      );
                      return;
                    }
                    if (
                      !isCharacterDefeated(current) &&
                      player().activeCharacterId !== current.id
                    ) {
                      dispatch({
                        type: "setActiveCharacter",
                        who: props.who,
                        characterId: current.id,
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
          isSelected={isActive({ kind: "combatStatuses", who: props.who })}
          onClick={() =>
            setSelectedSection({ kind: "combatStatuses", who: props.who })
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
          isSelected={isActive({ kind: "summons", who: props.who })}
          onClick={() =>
            setSelectedSection({ kind: "summons", who: props.who })
          }
        />
      </div>
    </div>
  );

  const cardsRow = () => (
    <div class="gi-board-cards-row">
      <PileZoneCard
        who={props.who}
        items={player().pile}
        max={gameState().config.maxPileCount}
        isSelected={isActive({ kind: "pile", who: props.who })}
        onClick={() => setSelectedSection({ kind: "pile", who: props.who })}
        canAcceptDrop={canDropToPile}
        onDropItem={(item) => {
          if (item.kind === "entity") {
            dispatch({
              type: "transferEntity",
              from: item.target,
              to: { kind: "collection", who: props.who, area: "pile" },
              index: item.index,
            });
          }
        }}
      />
      <HandsZoneCard
        who={props.who}
        items={player().hands}
        max={gameState().config.maxHandsCount}
        isSelected={isActive({ kind: "hands", who: props.who })}
        onClick={() => setSelectedSection({ kind: "hands", who: props.who })}
        canAcceptDrop={canDropToHands}
        onDropItem={(item) => {
          if (item.kind === "entity") {
            dispatch({
              type: "transferEntity",
              from: item.target,
              to: { kind: "collection", who: props.who, area: "hands" },
              index: item.index,
            });
          }
        }}
      />
    </div>
  );

  return (
    <div class="gi-player-panel">
      <Show
        when={props.mirrored}
        fallback={
          <>
            {battlefield()}
            {cardsRow()}
            <PlayerHeaderBar who={props.who} />
          </>
        }
      >
        <PlayerHeaderBar who={props.who} />
        {cardsRow()}
        {battlefield()}
      </Show>
    </div>
  );
}

export function BoardCanvas() {
  const { gameState, selectedSection, setSelectedSection, t } =
    useStateEditorContext();
  const globalSelected = () => selectedSection().kind === "global";

  return (
    <div class="gi-board-inner">
      <PlayerBoardPanel who={1} mirrored />

      <button
        type="button"
        aria-pressed={globalSelected() ? "true" : "false"}
        onClick={() => setSelectedSection({ kind: "global" })}
        class={[
          "gi-global-bar w-full flex flex-wrap items-center justify-between gap-3 rounded-[10px] border px-3.5 py-2 text-left transition-all cursor-pointer",
          globalSelected()
            ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
            : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] hover:border-[var(--gi-editor-border-strong)]",
        ]}
      >
        <span class="gi-board-title text-[13px] font-semibold text-[var(--gi-editor-text)]">
          {t("globalTitle")}
        </span>

        <span class="gi-board-meta text-[12px] font-medium text-[var(--gi-editor-text-secondary)] gi-tabular">
          {t("roundBadge", { round: gameState().roundNumber })} ·{" "}
          {getPhaseLabel(gameState().phase, t)} ·{" "}
          {t("currentTurnSummary", { who: gameState().currentTurn })}
        </span>
      </button>

      <PlayerBoardPanel who={0} />
    </div>
  );
}

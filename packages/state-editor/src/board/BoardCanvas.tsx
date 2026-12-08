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
import { getPhaseLabel } from "../state/constants";
import { getPlayer } from "../state/lookup";
import type { EditorSection, PlayerIndex } from "../state/types";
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
          <Badge tone="accent">{t("currentTurnBadge")}</Badge>
        </Show>

        <button
          type="button"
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
  const { gameState, selectedSection, setSelectedSection, t } =
    useStateEditorContext();
  const player = () => getPlayer(gameState(), props.who);
  const isActive = (section: EditorSection) =>
    isShallowEqual(selectedSection(), section);

  const battlefield = () => (
    <div
      class={[
        "gi-board-battlefield",
        props.mirrored ? "gi-board-battlefield-mirrored" : "",
      ]}
    >
      <div class="gi-board-supports min-w-0">
        <EntityGridZoneCard
          title={t("supports")}
          items={player().supports}
          max={gameState().config.maxSupportsCount}
          isSelected={isActive({ kind: "supports", who: props.who })}
          onClick={() =>
            setSelectedSection({ kind: "supports", who: props.who })
          }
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
        items={player().pile}
        max={gameState().config.maxPileCount}
        isSelected={isActive({ kind: "pile", who: props.who })}
        onClick={() => setSelectedSection({ kind: "pile", who: props.who })}
      />
      <HandsZoneCard
        items={player().hands}
        max={gameState().config.maxHandsCount}
        isSelected={isActive({ kind: "hands", who: props.who })}
        onClick={() => setSelectedSection({ kind: "hands", who: props.who })}
      />
    </div>
  );

  return (
    <div class="space-y-2">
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
        onClick={() => setSelectedSection({ kind: "global" })}
        class={[
          "gi-global-bar w-full flex flex-wrap items-center justify-between gap-3 rounded-[8px] border px-3.5 py-2 text-left transition-all cursor-pointer",
          globalSelected()
            ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] ring-1 ring-[var(--gi-editor-accent)]"
            : "border-transparent bg-[var(--gi-editor-zone-bg)] hover:bg-[var(--gi-editor-zone-hover)]",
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

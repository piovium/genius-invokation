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

/* @refresh reload */

import "./index";

import { makePersisted } from "@solid-primitives/storage";
import { For, createMemo, createSignal, onSettled } from "solid-js";
import { render } from "@solidjs/web";
import getData from "@gi-tcg/data";
import { CURRENT_VERSION, Game, type GameState } from "@gi-tcg/core";
import { Aura, DiceType } from "@gi-tcg/typings";
import { GameStateEditor } from "./GameStateEditor";
import { cloneGameState, createDefaultGameState, normalizeEditableInitialState } from "./state/factory";
import { addEntity, canEquipToCharacter, setDicePreset } from "./state/ops";
import { createEntityState } from "./state/factory";
import {
  buildStateShareUrl,
  decodeStateUrlToken,
  parseStateSnapshot,
  readStateHashParam,
  serializeStateSnapshot,
} from "./state/serialization";
import type { MutableDraft } from "./state/types";
import { Button } from "./ui/Controls";

const STORAGE_KEY = "gi-tcg-state-editor-latest";

function downloadState(serialized: string) {
  const blob = new Blob([serialized], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "resumable-game-state.json";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function createSampleMatchState(): GameState {
  const data = getData(CURRENT_VERSION);
  const entities = Array.from(data.entities.values());
  const cardIds = entities
    .filter(
      (def) =>
        def.type === "eventCard" ||
        def.type === "support" ||
        def.type === "equipment",
    )
    .slice(0, 12)
    .map((def) => def.id);
  const raw = Game.createInitialState({
    decks: [
      { characters: [1301, 1211, 1501], cards: cardIds },
      { characters: [1103, 1401, 1601], cards: cardIds },
    ],
    data,
    randomSeed: 2026,
  });
  const base = normalizeEditableInitialState(raw);
  const draft = cloneGameState(base) as MutableDraft<GameState>;
  draft.roundNumber = 2;
  draft.phase = "action";
  draft.prevPhase = "roll";
  draft.currentTurn = 0;

  const p0Chars = draft.players[0].characters;
  const p1Chars = draft.players[1].characters;
  if (p0Chars[0]) {
    p0Chars[0].variables.health = 7;
    p0Chars[0].variables.energy = 2;
    p0Chars[0].variables.aura = Aura.Hydro;
  }
  if (p0Chars[1]) {
    draft.players[0].activeCharacterId = p0Chars[1].id;
    p0Chars[1].variables.health = 9;
    p0Chars[1].variables.energy = 1;
    p0Chars[1].variables.aura = Aura.Pyro;
  }
  if (p1Chars[0]) {
    p1Chars[0].variables.health = 6;
    p1Chars[0].variables.energy = 2;
    p1Chars[0].variables.aura = Aura.Electro;
  }
  if (p1Chars[1]) {
    draft.players[1].activeCharacterId = p1Chars[1].id;
    p1Chars[1].variables.health = 8;
    p1Chars[1].variables.energy = 1;
  }

  const supportDefs = entities.filter((def) => def.type === "support").slice(0, 3);
  const summonDefs = entities.filter((def) => def.type === "summon").slice(0, 3);
  const combatStatusDef = entities.find((def) => def.type === "combatStatus");
  const handDefs = entities
    .filter((def) => def.type === "eventCard" || def.type === "equipment")
    .slice(0, 6);

  supportDefs.forEach((def) => {
    addEntity(draft, { kind: "area", who: 0, area: "supports" }, def);
    addEntity(draft, { kind: "area", who: 1, area: "supports" }, def);
  });
  summonDefs.forEach((def) => {
    addEntity(draft, { kind: "area", who: 0, area: "summons" }, def);
    addEntity(draft, { kind: "area", who: 1, area: "summons" }, def);
  });
  if (combatStatusDef) {
    addEntity(draft, { kind: "area", who: 0, area: "combatStatuses" }, combatStatusDef);
    addEntity(draft, { kind: "area", who: 1, area: "combatStatuses" }, combatStatusDef);
  }
  handDefs.forEach((def, idx) => {
    addEntity(draft, { kind: "collection", who: 0, area: "hands" }, def);
    if (idx < 4) {
      addEntity(draft, { kind: "collection", who: 1, area: "hands" }, def);
    }
  });

  if (p0Chars[1]) {
    const equipDef = entities.find(
      (def) =>
        def.type === "equipment" &&
        canEquipToCharacter(createEntityState(def, -9000), p0Chars[1]).ok,
    );
    if (equipDef) {
      addEntity(
        draft,
        { kind: "characterEntities", characterId: p0Chars[1].id },
        equipDef,
      );
    }
  }

  setDicePreset(draft, 0, [
    DiceType.Omni,
    DiceType.Omni,
    DiceType.Pyro,
    DiceType.Pyro,
    DiceType.Hydro,
    DiceType.Hydro,
    DiceType.Anemo,
    DiceType.Anemo,
  ]);
  setDicePreset(draft, 1, [
    DiceType.Omni,
    DiceType.Cryo,
    DiceType.Cryo,
    DiceType.Electro,
    DiceType.Electro,
    DiceType.Geo,
  ]);
  return draft;
}

function App() {
  const [persistedState, setPersistedState] = makePersisted(
    createSignal<string | null>(null),
    { name: STORAGE_KEY },
  );
  const [sessionSeed, setSessionSeed] = createSignal<{
    readonly key: number;
    readonly state?: GameState;
  }>({ key: 0 });

  const initialState = createMemo(() => {
    const explicit = sessionSeed().state;
    if (explicit) {
      return explicit;
    }
    const source = persistedState();
    if (!source) {
      return undefined;
    }
    const parsed = parseStateSnapshot(source, getData(CURRENT_VERSION));
    return parsed.ok ? parsed.value : undefined;
  });

  const clearStateHash = () => {
    if (readStateHashParam(window.location.hash)) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
    }
  };

  const loadFromHash = async (hash: string) => {
    const entry = readStateHashParam(hash);
    if (!entry) {
      return;
    }
    const result = await decodeStateUrlToken(
      entry.token,
      getData(CURRENT_VERSION),
    );
    if (result.ok) {
      setSessionSeed((prev) => ({
        key: prev.key + 1,
        state: result.value,
      }));
    }
  };

  onSettled(() => {
    void loadFromHash(window.location.hash);
    const onHashChange = () => {
      void loadFromHash(window.location.hash);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => {
      window.removeEventListener("hashchange", onHashChange);
    };
  });

  const handleSubmit = (state: GameState) => {
    const serialized = serializeStateSnapshot(state);
    setPersistedState(serialized);
    downloadState(serialized);
  };

  const loadSample = () => {
    clearStateHash();
    setSessionSeed((prev) => ({
      key: prev.key + 1,
      state: createSampleMatchState(),
    }));
  };

  const resetBlank = () => {
    clearStateHash();
    setPersistedState(null);
    setSessionSeed((prev) => ({
      key: prev.key + 1,
      state: createDefaultGameState(),
    }));
  };

  return (
    <For each={[sessionSeed().key]}>
      {() => (
        <GameStateEditor
          initialValue={initialState()}
          onSubmit={handleSubmit}
          shareUrlBuilder={(token) =>
            buildStateShareUrl(window.location.href, token, "state")
          }
        >
          <div class="flex items-center gap-1">
            <Button size="sm" variant="accentSoft" onClick={loadSample}>
              示例对局
            </Button>
            <Button size="sm" variant="subtle" onClick={resetBlank}>
              空白
            </Button>
          </div>
        </GameStateEditor>
      )}
    </For>
  );
}

const rootElement = document.getElementById("root");
if (rootElement) {
  render(() => <App />, rootElement);
}

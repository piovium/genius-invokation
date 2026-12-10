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

import type { EntityState } from "@gi-tcg/core";
import type { StateEditorContextValue } from "../context";
import { getDefinitionName } from "../state/catalog";
import { getCharacter } from "../state/lookup";
import {
  equipEntityToCharacter,
  replaceCharacter,
  transformCharacterDefinition,
} from "../state/mutations";
import { findExistingCategoryConflict } from "../state/rules";
import type { PlayerIndex } from "../state/types";
import { ConfirmModal } from "../ui/Modal";
import { CharacterPickerModal } from "./modals/CharacterPickerModal";

export function equipHandCardWithConfirm(
  ctx: Pick<
    StateEditorContextValue,
    "gameState" | "updateState" | "openModal" | "locale" | "t"
  >,
  who: PlayerIndex,
  card: EntityState,
  cardIndex: number,
  characterId: number,
) {
  const player = ctx.gameState().players[who];
  const characterIndex = player.characters.findIndex(
    (ch) => ch?.id === characterId,
  );
  const destination = getCharacter(ctx.gameState(), characterId);
  if (!destination || characterIndex === -1) {
    return;
  }
  const conflict = findExistingCategoryConflict(
    destination.entities,
    card.definition,
  );
  if (conflict) {
    const existing = destination.entities[conflict.index];
    ctx.openModal(() => (
      <ConfirmModal
        title={ctx.t("overwriteEquipTitle")}
        message={ctx.t("overwriteEquipMessage", {
          name: existing
            ? getDefinitionName(existing.definition, ctx.locale())
            : "",
        })}
        confirmText={ctx.t("confirmOverride")}
        onConfirm={() => {
          ctx.updateState((draft) => {
            const livePlayer = draft.players[who];
            const liveIndex = livePlayer.hands.findIndex(
              (item) => item.id === card.id,
            );
            const liveCharIndex = livePlayer.characters.findIndex(
              (ch) => ch?.id === characterId,
            );
            if (liveIndex === -1 || liveCharIndex === -1) {
              return;
            }
            equipEntityToCharacter(
              draft,
              { kind: "collection", who, area: "hands" },
              liveIndex,
              who,
              liveCharIndex,
              true,
            );
          });
        }}
      />
    ));
    return;
  }
  ctx.updateState((draft) => {
    equipEntityToCharacter(
      draft,
      { kind: "collection", who, area: "hands" },
      cardIndex,
      who,
      characterIndex,
      false,
    );
  });
}

export function openCharacterPickerModal(
  ctx: Pick<StateEditorContextValue, "gameState" | "updateState" | "openModal">,
  who: PlayerIndex,
  characterIndex: number,
  mode: "replace" | "transform" = "replace",
) {
  const player = ctx.gameState().players[who];
  const existingIds = new Set(
    player.characters
      .map((item) => item?.definition.id)
      .filter((id): id is number => typeof id === "number"),
  );
  const currentDefId = player.characters[characterIndex]?.definition.id;
  ctx.openModal(() => (
    <CharacterPickerModal
      excludedDefinitionIds={existingIds}
      currentDefinitionId={currentDefId}
      onSelect={(definition) => {
        ctx.updateState((draft) => {
          if (mode === "transform") {
            transformCharacterDefinition(draft, who, characterIndex, definition);
          } else {
            replaceCharacter(draft, who, characterIndex, definition);
          }
        });
      }}
    />
  ));
}

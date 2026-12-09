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
import { getCharacter, getPlayer } from "../state/lookup";
import { findExistingCategoryConflict } from "../state/rules";
import type { PlayerIndex } from "../state/types";
import { ConfirmModal } from "../ui/Modal";
import { CharacterPickerModal } from "./modals/CharacterPickerModal";

export function equipHandCardWithConfirm(
  ctx: Pick<StateEditorContextValue, "gameState" | "dispatch" | "openModal" | "locale" | "t">,
  who: PlayerIndex,
  card: EntityState,
  cardIndex: number,
  characterId: number,
) {
  const destination = getCharacter(ctx.gameState(), characterId);
  if (!destination) {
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
          const liveIndex = getPlayer(ctx.gameState(), who).hands.findIndex(
            (item) => item.id === card.id,
          );
          if (liveIndex === -1) {
            return;
          }
          ctx.dispatch({
            type: "equipHandCardToCharacter",
            who,
            cardIndex: liveIndex,
            characterId,
            replaceExisting: true,
          });
        }}
      />
    ));
    return;
  }
  ctx.dispatch({
    type: "equipHandCardToCharacter",
    who,
    cardIndex,
    characterId,
    replaceExisting: false,
  });
}

export function openCharacterPickerModal(
  ctx: Pick<StateEditorContextValue, "gameState" | "dispatch" | "openModal">,
  who: PlayerIndex,
  characterIndex: number,
) {
  const player = getPlayer(ctx.gameState(), who);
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
        ctx.dispatch({
          type: "replaceCharacter",
          who,
          characterIndex,
          definition,
        });
      }}
    />
  ));
}

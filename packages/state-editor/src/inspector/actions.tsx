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

import type {
  AttachmentDefinition,
  EntityDefinition,
  EntityState,
} from "@gi-tcg/core";
import type { StateEditorContextValue } from "../context";
import { getDefinitionName } from "../state/catalog";
import { getCharacter, getEntity, getEntityList } from "../state/lookup";
import {
  addAttachment,
  addEntity,
  equipEntityToCharacter,
  moveEntity,
  removeAttachment,
  removeEntity,
  replaceCharacter,
  transformCharacterDefinition,
} from "../state/mutations";
import {
  findDuplicateDefinitionIndex,
  findExistingCategoryConflict,
  getCharacterTransformFormIds,
  getEquipmentInvalidity,
} from "../state/rules";
import type {
  EntityListTarget,
  PlayerEntityArea,
  PlayerIndex,
} from "../state/types";
import { ConfirmModal } from "../ui/Modal";
import { CharacterPickerModal } from "./modals/CharacterPickerModal";

type EditorActionCtx = Pick<
  StateEditorContextValue,
  "gameState" | "updateState" | "openModal" | "locale" | "t"
>;

export function addEntityWithConfirm(
  ctx: EditorActionCtx,
  target: EntityListTarget,
  definition: EntityDefinition,
): boolean {
  if (target.kind === "characterEntities") {
    const char = getCharacter(ctx.gameState(), target.characterId);
    if (!char) {
      return false;
    }
    if (definition.type === "equipment") {
      const invalidity = getEquipmentInvalidity(definition, char.definition);
      if (invalidity) {
        const name = getDefinitionName(definition, ctx.locale());
        ctx.openModal(() => (
          <ConfirmModal
            title={ctx.t("invalidEntityTitle")}
            message={ctx.t(
              invalidity === "weapon"
                ? "invalidWeaponMessage"
                : "invalidTalentMessage",
              { name },
            )}
            confirmText={ctx.t("gotIt")}
            tone="primary"
            showCancel={false}
          />
        ));
        return false;
      }
    }

    const dupIndex = findDuplicateDefinitionIndex(char.entities, definition.id);
    if (dupIndex !== -1) {
      const name = getDefinitionName(definition, ctx.locale());
      ctx.openModal(() => (
        <ConfirmModal
          title={ctx.t("duplicateEntityTitle")}
          message={ctx.t("duplicateCharacterEntityMessage", { name })}
          confirmText={ctx.t("confirmOverride")}
          onConfirm={() => {
            ctx.updateState((draft) => {
              const live = getCharacter(draft, target.characterId);
              if (!live) {
                return false;
              }
              const liveDup = findDuplicateDefinitionIndex(
                live.entities,
                definition.id,
              );
              if (liveDup !== -1) {
                removeEntity(draft, target, liveDup);
              }
              addEntity(draft, target, definition);
            });
          }}
        />
      ));
      return true;
    }

    const conflict = findExistingCategoryConflict(char.entities, definition);
    if (conflict) {
      const existing = char.entities[conflict.index];
      const categoryLabel = ctx.t(`equipCategory.${conflict.category}`);
      ctx.openModal(() => (
        <ConfirmModal
          title={ctx.t("existingCategoryTitle", { category: categoryLabel })}
          message={ctx.t("replaceCategoryMessage", {
            category: categoryLabel,
            existing: existing
              ? getDefinitionName(existing.definition, ctx.locale())
              : "",
            incoming: getDefinitionName(definition, ctx.locale()),
          })}
          confirmText={ctx.t("confirmReplace")}
          onConfirm={() => {
            ctx.updateState((draft) => {
              const live = getCharacter(draft, target.characterId);
              if (!live) {
                return false;
              }
              const liveConflict = findExistingCategoryConflict(
                live.entities,
                definition,
              );
              if (liveConflict) {
                removeEntity(draft, target, liveConflict.index);
              }
              addEntity(draft, target, definition);
            });
          }}
        />
      ));
      return true;
    }

    ctx.updateState((draft) => {
      addEntity(draft, target, definition);
    });
    return true;
  }

  const list = getEntityList(ctx.gameState(), target);
  if (!list) {
    return false;
  }
  const shouldDeduplicate =
    target.kind === "area" &&
    (target.area === "summons" || target.area === "combatStatuses");
  const dupIndex = shouldDeduplicate
    ? findDuplicateDefinitionIndex(list, definition.id)
    : -1;
  if (dupIndex !== -1) {
    const name = getDefinitionName(definition, ctx.locale());
    ctx.openModal(() => (
      <ConfirmModal
        title={ctx.t("duplicateEntityTitle")}
        message={ctx.t("duplicateAreaEntityMessage", { name })}
        confirmText={ctx.t("confirmOverride")}
        onConfirm={() => {
          ctx.updateState((draft) => {
            const liveList = getEntityList(draft, target);
            if (!liveList) {
              return false;
            }
            const liveDup = findDuplicateDefinitionIndex(
              liveList,
              definition.id,
            );
            if (liveDup !== -1) {
              removeEntity(draft, target, liveDup);
            }
            addEntity(draft, target, definition);
          });
        }}
      />
    ));
    return true;
  }

  ctx.updateState((draft) => {
    addEntity(draft, target, definition);
  });
  return true;
}

export function addAttachmentWithConfirm(
  ctx: EditorActionCtx,
  entityId: number,
  definition: AttachmentDefinition,
): void {
  const current = getEntity(ctx.gameState(), entityId);
  if (!current) {
    return;
  }
  const dupIndex = findDuplicateDefinitionIndex(
    current.attachments,
    definition.id,
  );
  if (dupIndex !== -1) {
    const name = getDefinitionName(definition, ctx.locale());
    ctx.openModal(() => (
      <ConfirmModal
        title={ctx.t("duplicateAttachmentTitle")}
        message={ctx.t("duplicateAttachmentMessage", { name })}
        confirmText={ctx.t("confirmOverride")}
        onConfirm={() => {
          ctx.updateState((draft) => {
            const live = getEntity(draft, entityId);
            if (!live) {
              return false;
            }
            const liveDup = findDuplicateDefinitionIndex(
              live.attachments,
              definition.id,
            );
            if (liveDup !== -1) {
              removeAttachment(draft, entityId, liveDup);
            }
            addAttachment(draft, entityId, definition);
          });
        }}
      />
    ));
    return;
  }
  ctx.updateState((draft) => {
    addAttachment(draft, entityId, definition);
  });
}

export function moveEntityToAreaWithConfirm(
  ctx: EditorActionCtx,
  fromWho: PlayerIndex,
  toWho: PlayerIndex,
  area: PlayerEntityArea,
  movingEntity: EntityState,
  fromIndex: number,
): void {
  const fromTarget = { kind: "area", who: fromWho, area } as const;
  const toTarget = { kind: "area", who: toWho, area } as const;
  if (area !== "supports") {
    const destList = ctx.gameState().players[toWho][area];
    const dupIndex = findDuplicateDefinitionIndex(
      destList,
      movingEntity.definition.id,
    );
    if (dupIndex !== -1) {
      const name = getDefinitionName(movingEntity.definition, ctx.locale());
      ctx.openModal(() => (
        <ConfirmModal
          title={ctx.t("duplicateEntityTitle")}
          message={ctx.t("duplicateAreaEntityMessage", { name })}
          confirmText={ctx.t("confirmOverride")}
          onConfirm={() => {
            ctx.updateState((draft) => {
              const liveFromIndex = draft.players[fromWho][area].findIndex(
                (item) => item.id === movingEntity.id,
              );
              if (liveFromIndex === -1) {
                return false;
              }
              const liveDestList = draft.players[toWho][area];
              const liveDupIndex = findDuplicateDefinitionIndex(
                liveDestList,
                movingEntity.definition.id,
              );
              if (liveDupIndex !== -1) {
                removeEntity(draft, toTarget, liveDupIndex);
              }
              moveEntity(draft, fromTarget, liveFromIndex, toTarget);
            });
          }}
        />
      ));
      return;
    }
  }
  ctx.updateState((draft) => {
    moveEntity(draft, fromTarget, fromIndex, toTarget);
  });
}

export function equipEntityWithConfirm(
  ctx: EditorActionCtx,
  sourceTarget: EntityListTarget,
  entity: EntityState,
  entityIndex: number,
  who: PlayerIndex,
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
    entity.definition,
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
            const liveList =
              sourceTarget.kind === "characterEntities"
                ? getCharacter(draft, sourceTarget.characterId)?.entities
                : draft.players[sourceTarget.who][sourceTarget.area];
            const liveIndex =
              liveList?.findIndex((item) => item.id === entity.id) ?? -1;
            const liveCharIndex = livePlayer.characters.findIndex(
              (ch) => ch?.id === characterId,
            );
            if (liveIndex === -1 || liveCharIndex === -1) {
              return false;
            }
            equipEntityToCharacter(
              draft,
              sourceTarget,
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
      sourceTarget,
      entityIndex,
      who,
      characterIndex,
      false,
    );
  });
}

export function equipHandCardWithConfirm(
  ctx: EditorActionCtx,
  who: PlayerIndex,
  card: EntityState,
  cardIndex: number,
  characterId: number,
) {
  equipEntityWithConfirm(
    ctx,
    { kind: "collection", who, area: "hands" },
    card,
    cardIndex,
    who,
    characterId,
  );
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
  const allowedDefinitionIds =
    mode === "transform" && typeof currentDefId === "number"
      ? getCharacterTransformFormIds(currentDefId)
      : undefined;
  ctx.openModal(() => (
    <CharacterPickerModal
      excludedDefinitionIds={existingIds}
      currentDefinitionId={currentDefId}
      allowedDefinitionIds={allowedDefinitionIds}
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

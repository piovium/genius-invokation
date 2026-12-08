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
  CharacterDefinition,
  CharacterState,
  EntityDefinition,
  EntityType,
  GameState,
  PlayerState,
} from "@gi-tcg/core";
import type { Draft } from "immer";

export type PlayerIndex = 0 | 1;

export type EditablePhase = "roll" | "action" | "end";

export type EditorThemeMode = "system" | "light" | "dark";

export type EditorEntityArea =
  | "combatStatuses"
  | "supports"
  | "summons"
  | "hands"
  | "pile"
  | "characterEntities";

export type PlayerEntityArea = "combatStatuses" | "supports" | "summons";

export type CardCollectionArea = "hands" | "pile";

export type EquipmentCategory =
  | "weapon"
  | "artifact"
  | "technique"
  | "talent"
  | "other";

export type ConflictEquipmentCategory = "weapon" | "artifact" | "technique";

export type EditorSection =
  | { readonly kind: "global" }
  | { readonly kind: "pile"; readonly who: PlayerIndex }
  | { readonly kind: "hands"; readonly who: PlayerIndex }
  | {
      readonly kind: "character";
      readonly who: PlayerIndex;
      readonly characterIndex: number;
    }
  | { readonly kind: "supports"; readonly who: PlayerIndex }
  | { readonly kind: "summons"; readonly who: PlayerIndex }
  | { readonly kind: "combatStatuses"; readonly who: PlayerIndex }
  | { readonly kind: "dice"; readonly who: PlayerIndex }
  | { readonly kind: "playerInfo"; readonly who: PlayerIndex }
  | { readonly kind: "deckImport"; readonly who: PlayerIndex };

export interface ValidationIssue {
  readonly message: string;
  readonly section?: EditorSection;
}

export type UpdateGameState = (
  updater: (draft: Draft<GameState>) => void,
) => void;

export interface AssetOption<TDefinition> {
  readonly id: number;
  readonly name: string;
  readonly search: string;
  readonly definition: TDefinition;
}

export interface InitiativeSkillOption extends AssetOption<{ id: number }> {
  readonly id: number;
  readonly name: string;
}

export interface EditorCatalog {
  readonly characters: readonly AssetOption<CharacterDefinition>[];
  readonly attachments: readonly AssetOption<AttachmentDefinition>[];
  readonly entitiesByType: Record<
    EntityType | "characterEntities" | "cardEntities",
    readonly AssetOption<EntityDefinition>[]
  >;
  readonly initiativeSkillsByCharacterId: ReadonlyMap<
    number,
    readonly InitiativeSkillOption[]
  >;
  readonly allInitiativeSkills: readonly InitiativeSkillOption[];
}

export interface LoosePlayerState extends Omit<PlayerState, "characters"> {
  readonly characters: readonly (CharacterState | null)[];
}

export interface CharacterEnergyInfo {
  readonly variableName: string;
  readonly label: string;
  readonly maxLabel: string;
  readonly current: number;
  readonly max: number;
  readonly isSpecial: boolean;
}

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
  CharacterVariables,
  EntityDefinition,
  EntityType,
  ExtensionDefinition,
  GameData,
  GameState,
  InitiativeSkillDefinition,
  PlayerState,
} from "@gi-tcg/core";

type AtomicDraftType =
  | GameData
  | CharacterDefinition
  | EntityDefinition
  | AttachmentDefinition
  | ExtensionDefinition;

/** Deeply mutable view of a Solid store draft while keeping static definition and game data refs intact. */
export type MutableDraft<T> = T extends AtomicDraftType
  ? T
  : T extends ReadonlyMap<infer K, infer V>
    ? Map<K, V>
    : T extends ReadonlySet<infer V>
      ? Set<V>
      : T extends readonly [infer A, infer B]
        ? [MutableDraft<A>, MutableDraft<B>]
        : T extends readonly (infer U)[]
          ? MutableDraft<U>[]
          : T extends object
            ? { -readonly [K in keyof T]: MutableDraft<T[K]> }
            : T;

export type PlayerIndex = 0 | 1;

export type CharacterSlotIndex = 0 | 1 | 2;

export type CapacityArea =
  | "hands"
  | "pile"
  | "supports"
  | "summons"
  | "dice";

export type EditablePhase =
  | "initHands"
  | "initActives"
  | "roll"
  | "action"
  | "end";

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

export type EntityListTarget =
  | { readonly kind: "characterEntities"; readonly characterId: number }
  | {
      readonly kind: "area";
      readonly who: PlayerIndex;
      readonly area: PlayerEntityArea;
    }
  | {
      readonly kind: "collection";
      readonly who: PlayerIndex;
      readonly area: CardCollectionArea;
    };

export type EditorDropDestination =
  | {
      readonly kind: "character";
      readonly who: PlayerIndex;
      readonly characterIndex: number;
    }
  | {
      readonly kind: "area";
      readonly who: PlayerIndex;
      readonly area: PlayerEntityArea;
    }
  | {
      readonly kind: "collection";
      readonly who: PlayerIndex;
      readonly area: CardCollectionArea;
    };

export type EquipmentCategory =
  | "weapon"
  | "artifact"
  | "technique"
  | "talent"
  | "other";

export type ConflictEquipmentCategory = "weapon" | "artifact" | "technique";

/** Boolean player flags defined on {@link PlayerState}. */
export type PlayerBooleanFlag = {
  [K in keyof PlayerState]: PlayerState[K] extends boolean ? K : never;
}[keyof PlayerState];

/** Editable player-level status keys. */
export type PlayerFlagKey = PlayerBooleanFlag | "plungingStatus";

/** Known core keys present on every character's variable table, derived from {@link CharacterVariables}. */
export type CoreCharacterVariableKey = keyof {
  [K in keyof CharacterVariables as string extends K
    ? never
    : number extends K
      ? never
      : symbol extends K
        ? never
        : K]: 0;
};

/** Active inspector section selection within the editor workspace. */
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

/** Drag-and-drop payload carried across board zones and inspector lists. */
export type EditorDragItem =
  | {
      readonly kind: "character";
      readonly who: PlayerIndex;
      readonly index: number;
    }
  | {
      readonly kind: "entity";
      readonly target: EntityListTarget;
      readonly index: number;
      readonly entityId: number;
    }
  | {
      readonly kind: "attachment";
      readonly entityId: number;
      readonly index: number;
    };

export type UpdateGameState = (
  updater: (draft: MutableDraft<GameState>) => boolean | void,
  options?: { readonly coalesceKey?: string },
) => void;

export type ValidationIssueTarget =
  | {
      readonly kind: "entity";
      readonly listTarget: EntityListTarget;
      readonly entityId: number;
    }
  | {
      readonly kind: "attachment";
      readonly entityId: number;
      readonly attachmentId: number;
    }
  | {
      readonly kind: "extension";
      readonly extensionId: number;
    };

export interface ValidationIssue {
  readonly message: string;
  readonly section?: EditorSection;
  readonly target?: ValidationIssueTarget;
  readonly repair?: (draft: MutableDraft<GameState>) => void;
}

export type EquipFailureReason =
  | "notEquipment"
  | "defeated"
  | "weaponMismatch"
  | "talentRestricted";

export type EquipCheckResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: EquipFailureReason };

export type DeckImportError =
  | { readonly kind: "invalidShareCode"; readonly message: string }
  | { readonly kind: "invalidCharacterCount" }
  | { readonly kind: "unknownCharacter"; readonly id: number }
  | { readonly kind: "unknownCard"; readonly id: number };

export interface ParsedDeckCode {
  readonly characters: readonly [number, number, number];
  readonly cards: readonly number[];
}

export type DeckParseResult =
  | { readonly ok: true; readonly value: ParsedDeckCode }
  | { readonly ok: false; readonly error: DeckImportError };

export interface AssetOption<TDefinition> {
  readonly id: number;
  readonly name: string;
  readonly search: string;
  readonly definition: TDefinition;
}

export interface InitiativeSkillOption extends AssetOption<{ id: number }> {
  readonly id: number;
  readonly name: string;
  readonly skill?: InitiativeSkillDefinition;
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
  readonly current: number;
  readonly max: number;
  readonly isSpecial: boolean;
}

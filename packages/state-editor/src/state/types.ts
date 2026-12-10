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
  GameState,
  PhaseType,
  PlayerState,
} from "@gi-tcg/core";
import type { EditorCommand } from "./commands";

export type PlayerIndex = 0 | 1;

export type CharacterSlotIndex = 0 | 1 | 2;

export type GlobalIntegerField =
  | "randomSeed"
  | "randomIterator"
  | "nextId"
  | "roundNumber";

export type CapacityArea =
  | "hands"
  | "pile"
  | "supports"
  | "summons"
  | "dice";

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
      readonly area: "supports";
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

/** Player boolean flags exposed in the state editor. */
export type EditablePlayerBooleanFlag = Exclude<
  PlayerBooleanFlag,
  "defeatedSwitching"
>;

/** Editable player-level status keys. */
export type PlayerFlagKey = EditablePlayerBooleanFlag | "plungingStatus";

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

export type SafeIntegerTarget =
  | { readonly kind: "global"; readonly field: GlobalIntegerField }
  | {
      readonly kind: "characterVariable";
      readonly who: PlayerIndex;
      readonly defId: number;
      readonly id: number;
      readonly key: string;
    }
  | {
      readonly kind: "characterEntityVariable";
      readonly who: PlayerIndex;
      readonly charDefId: number;
      readonly charId: number;
      readonly defId: number;
      readonly id: number;
      readonly key: string;
    }
  | {
      readonly kind: "areaEntityVariable";
      readonly who: PlayerIndex;
      readonly defId: number;
      readonly id: number;
      readonly key: string;
    };

export type ValidationMessage =
  | { readonly kind: "notSafeInteger"; readonly target: SafeIntegerTarget }
  | { readonly kind: "roundOutOfRange" }
  | { readonly kind: "unsupportedPhase"; readonly phase: PhaseType }
  | { readonly kind: "invalidCurrentTurn" }
  | { readonly kind: "winnerMustBeNull" }
  | { readonly kind: "playerWhoMismatch"; readonly who: PlayerIndex }
  | { readonly kind: "characterCountInvalid"; readonly who: PlayerIndex }
  | { readonly kind: "activeCharacterMissing"; readonly who: PlayerIndex }
  | {
      readonly kind: "capacityExceeded";
      readonly who: PlayerIndex;
      readonly area: CapacityArea;
    }
  | { readonly kind: "invalidDice"; readonly who: PlayerIndex }
  | { readonly kind: "invalidRoundSkillChar"; readonly who: PlayerIndex }
  | { readonly kind: "invalidRoundSkill"; readonly who: PlayerIndex }
  | {
      readonly kind: "invalidAura";
      readonly who: PlayerIndex;
      readonly defId: number;
    }
  | {
      readonly kind: "invalidAliveFlag";
      readonly who: PlayerIndex;
      readonly defId: number;
    }
  | { readonly kind: "duplicateIds" }
  | {
      readonly kind: "extensionType";
      readonly extensionId: number;
      readonly path: string;
      readonly expected: "object" | "array" | "number" | "boolean";
    }
  | {
      readonly kind: "extensionTupleLength";
      readonly extensionId: number;
      readonly path: string;
      readonly expected: number;
      readonly actual: number;
    };

declare const ValidatedStateBrand: unique symbol;

/** Branded {@link GameState} minted solely by {@link validateState} when no validation issues exist. */
export type ValidatedGameState = GameState & {
  readonly [ValidatedStateBrand]: "ValidatedGameState";
};

/** Discriminated validation outcome mirroring an Either type. */
export type Validation<E, A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly errors: readonly E[] };

/** Structured validation diagnostic with optional navigation target and atomic quick-fix command. */
export interface ValidationIssue {
  readonly message: ValidationMessage;
  readonly section?: EditorSection;
  readonly repair?: EditorCommand;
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

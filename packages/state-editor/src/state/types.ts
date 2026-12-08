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
import type { I18nKey } from "../i18n";
import type { EditorCommand } from "./commands";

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

export type EquipmentCategory =
  | "weapon"
  | "artifact"
  | "technique"
  | "talent"
  | "other";

export type ConflictEquipmentCategory = "weapon" | "artifact" | "technique";

export type PlayerFlagMap = Pick<
  PlayerState,
  | "declaredEnd"
  | "hasDefeated"
  | "canCharged"
  | "plungingStatus"
  | "legendUsed"
  | "skipNextTurn"
>;

export type PlayerFlagKey = keyof PlayerFlagMap;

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
  | { readonly kind: "global"; readonly labelKey: I18nKey }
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
  | {
      readonly kind: "simple";
      readonly key: I18nKey;
      readonly params?: Readonly<Record<string, string | number>>;
    }
  | {
      readonly kind: "notSafeInteger";
      readonly target: SafeIntegerTarget;
    }
  | {
      readonly kind: "extensionType";
      readonly extensionId: number;
      readonly path: string;
      readonly expected: "object" | "array" | "number" | "boolean";
    };

declare const ValidatedStateBrand: unique symbol;

export type ValidatedGameState = GameState & {
  readonly [ValidatedStateBrand]: "ValidatedGameState";
};

export type Validation<E, A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly errors: readonly E[] };

export interface ValidationIssue {
  readonly message: ValidationMessage;
  readonly section?: EditorSection;
  readonly repair?: EditorCommand;
}

export type EquipFailureReason =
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

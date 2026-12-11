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

export {
  buildBaseEditorCatalog,
  buildEditorCatalog,
  prioritizeEditorCatalog,
  type BaseEditorCatalog,
} from "./catalog";
export {
  AURA_META,
  AURA_OPTIONS,
  DICE_META,
  DICE_OPTIONS,
  EDITABLE_AURA_SET,
  EDITABLE_DICE_SET,
  EDITABLE_PHASE_SET,
  EDITABLE_PHASES,
  buildTeamPresetDice,
  getAuraLabel,
  getDiceLabel,
  getInsufficientDiceOptions,
  getPhaseLabel,
  getPhaseShortLabel,
  getPlayerTeamDiceTypes,
  getPlungingStatusOptions,
  type EditableAura,
  type EditableDiceType,
} from "./constants";
export {
  cloneEntityState,
  cloneGameState,
  createAttachmentState,
  createCharacterState,
  createDefaultGameState,
  createEntityState,
  normalizeEditableInitialState,
} from "./factory";
export {
  CORE_CHARACTER_VARIABLE_KEYS,
  findEntityById,
  getAttachment,
  getCharacter,
  getCharacterEnergy,
  getEntity,
  getEntityCounterValue,
  getEntityList,
  getEntityListLimit,
  getExtraCharacterVariables,
  isSameEntityListTarget,
  walkEntityTree,
  walkGameStates,
} from "./lookup";
export {
  addAttachment,
  addDice,
  addEntity,
  allocateNextId,
  clearBattlefield,
  cloneEntity,
  defeatCharacter,
  drawTopCard,
  equipEntityToCharacter,
  fillAllEnergy,
  healAllCharacters,
  importDeck,
  moveEntity,
  prepareNewRound,
  removeAttachment,
  removeCharacter,
  removeEntity,
  reorderAttachment,
  replaceCharacter,
  reviveCharacter,
  rollRandomDice,
  setDiceCount,
  setDicePreset,
  swapCharacters,
  swapPlayers,
  syncInitialPileFromPile,
  syncPileFromInitialPile,
  transformCharacterDefinition,
  updateRoundSkillLog,
} from "./mutations";
export {
  canDropDragItem,
  canEquipToCharacter,
  computeReorderDelta,
  filterValidCharacterEntities,
  findDuplicateDefinitionIndex,
  findExistingCategoryConflict,
  getBaseCharacterId,
  getCharacterTransformFormIds,
  getEquipmentCategory,
  getEquipmentInvalidity,
  getRelatedCharacterIdFromEntityId,
  isConflictEquipmentCategory,
  moveInArray,
  shuffleList,
  sortDiceList,
  sortImportedCards,
} from "./rules";
export {
  createSchemaDefault,
  isRecord,
  parseEditableSchema,
  validateEditableSchemaValue,
  type EditableSchema,
} from "./schema";
export {
  parseStateSnapshot,
  serializeStateSnapshot,
  type SnapshotParseResult,
} from "./snapshot";
export {
  DEFAULT_URL_STATE_PARAM,
  buildStateShareUrl,
  decodeStateUrlToken,
  encodeStateUrlToken,
  encodeStateUrlWithMeta,
  extractStateTokenFromInput,
  readStateHashParam,
  type EncodedStateUrlResult,
} from "./url";
export {
  normalizeGameVersion,
  resolveSnapshotGameData,
  type ResolvedSnapshotVersion,
} from "./version";
export {
  formatSectionLabel,
  isSameSection,
  sectionKey,
} from "./section";
export { validateGameState } from "./validator";
export type {
  CapacityArea,
  CardCollectionArea,
  CharacterSlotIndex,
  CoreCharacterVariableKey,
  EditablePhase,
  EditorCatalog,
  EditorDragItem,
  EditorDropDestination,
  EditorEntityArea,
  EditorSection,
  EntityListTarget,
  MutableDraft,
  PlayerBooleanFlag,
  PlayerEntityArea,
  PlayerFlagKey,
  PlayerIndex,
  UpdateGameState,
  ValidationIssue,
  ValidationIssueTarget,
} from "./types";

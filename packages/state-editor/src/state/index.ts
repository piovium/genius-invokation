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
  buildTeamPresetDice,
  getPlayerTeamDiceTypes,
  type EditableAura,
  type EditableDiceType,
} from "./constants";
export {
  applyEditorCommand,
  applyEditorCommands,
  executeEditorCommand,
  executeEditorCommands,
  getCommandCoalesceKey,
  type DispatchEditorCommand,
  type EditorCommand,
} from "./commands";
export { createDefaultGameState } from "./factory";
export {
  canRedoHistory,
  canUndoHistory,
  commitHistory,
  createEditorHistory,
  jumpHistory,
  redoHistory,
  undoHistory,
  type CommitHistoryOptions,
  type EditorHistory,
} from "./history";
export {
  getEntityList,
  getEntityListLimit,
  isSameEntityListTarget,
} from "./lookup";
export { canDropDragItem, createSeededRng } from "./rules";
export {
  createSchemaDefault,
  parseEditableSchema,
  validateEditableSchemaValue,
  type EditableSchema,
} from "./schema";
export {
  commitSessionCommands,
  createEditorSession,
  dispatchSessionCommand,
  fixAllSessionIssues,
  jumpSessionHistory,
  redoSession,
  replaceSessionState,
  undoSession,
  type EditorSession,
  type SessionHistoryLabel,
} from "./session";
export {
  parseStateSnapshot,
  serializeStateSnapshot,
  type SnapshotParseError,
  type SnapshotParseResult,
} from "./snapshot";
export { validateGameState, validateState } from "./validator";
export type {
  CapacityArea,
  CardCollectionArea,
  CharacterSlotIndex,
  CoreCharacterVariableKey,
  EditablePhase,
  EditablePlayerBooleanFlag,
  EditorCatalog,
  EditorDragItem,
  EditorDropDestination,
  EditorEntityArea,
  EditorSection,
  EntityListTarget,
  GlobalIntegerField,
  PlayerBooleanFlag,
  PlayerEntityArea,
  PlayerFlagKey,
  PlayerIndex,
  ValidatedGameState,
  Validation,
  ValidationIssue,
  ValidationMessage,
} from "./types";

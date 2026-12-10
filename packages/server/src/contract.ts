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
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import type { JSONParsed } from "hono/utils/types";
import type { DeckWithDeckModel as ServerDeckWithDeckModel } from "./decks/index.ts";
import type {
  ProfileDetail as ServerProfileDetail,
  ProfileList as ServerProfileList,
} from "./profiles/index.ts";
import type { ProfileSummary as ServerProfileSummary } from "./profiles/types.ts";
import type { RoomGameLog as ServerRoomGameLog } from "./rooms/routes.ts";
import type {
  PlayerInfo as ServerPlayerInfo,
  RoomConfig as ServerRoomConfig,
  RoomInfo as ServerRoomInfo,
  SSEInitialized as ServerSSEInitialized,
} from "./rooms/types.ts";
import type { UserInfo as ServerUserInfo } from "./users.ts";

export type { ApiApp } from "./app.ts";
export type { DeckVerificationErrorCode } from "./decks/verify.ts";
export type { ApiErrorBody, ApiValidationIssue } from "./http.ts";
export type {
  RoomStatus,
  RpcTimer,
  SSEClosed,
  SSEError,
  SSENotification,
  SSEOppRpc,
  SSEPayload,
  SSEPing,
  SSERpc,
  SSERpcData,
  SSEWaiting,
} from "./rooms/types.ts";

export type DeckWithDeckModel = JSONParsed<ServerDeckWithDeckModel>;
export type PlayerInfo = JSONParsed<ServerPlayerInfo>;
export type ProfileDetail = JSONParsed<ServerProfileDetail>;
export type ProfileList = JSONParsed<ServerProfileList>;
export type ProfileSummary = JSONParsed<ServerProfileSummary>;
export type RoomConfig = JSONParsed<ServerRoomConfig>;
export type RoomGameLog = JSONParsed<ServerRoomGameLog>;
export type RoomInfo = JSONParsed<ServerRoomInfo>;
export type SSEInitialized = JSONParsed<ServerSSEInitialized>;
export type UserInfo = JSONParsed<ServerUserInfo>;

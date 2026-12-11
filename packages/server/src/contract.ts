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
import type { DeckWithDeckModel as ServerDeckWithDeckModel } from "./domains/decks/index.ts";
import type {
  ProfileDetail as ServerProfileDetail,
  ProfileList as ServerProfileList,
} from "./domains/profiles/index.ts";
import type { ProfileSummary as ServerProfileSummary } from "./domains/profiles/types.ts";
import type { RoomGameLog as ServerRoomGameLog } from "./domains/rooms/routes.ts";
import type {
  CreateRoomResult as ServerCreateRoomResult,
  GuestCreateRoomResult as ServerGuestCreateRoomResult,
  GuestJoinRoomResult as ServerGuestJoinRoomResult,
  PlayerInfo as ServerPlayerInfo,
  RoomConfig as ServerRoomConfig,
  RoomInfo as ServerRoomInfo,
  SSEInitialized as ServerSSEInitialized,
  UserCreateRoomResult as ServerUserCreateRoomResult,
} from "./domains/rooms/types.ts";
import type { UserInfo as ServerUserInfo } from "./domains/users.ts";

export type { ApiApp } from "./app.ts";
export type { DeckVerificationErrorCode } from "./domains/decks/verify.ts";
export type { ApiErrorBody, ApiValidationIssue } from "./infra/http.ts";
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
} from "./domains/rooms/types.ts";
export type { SSEPayloadType } from "./protocol.ts";

export type CreateRoomResult = JSONParsed<ServerCreateRoomResult>;
export type DeckWithDeckModel = JSONParsed<ServerDeckWithDeckModel>;
export type GuestCreateRoomResult = JSONParsed<ServerGuestCreateRoomResult>;
export type GuestJoinRoomResult = JSONParsed<ServerGuestJoinRoomResult>;
export type PlayerInfo = JSONParsed<ServerPlayerInfo>;
export type ProfileDetail = JSONParsed<ServerProfileDetail>;
export type ProfileList = JSONParsed<ServerProfileList>;
export type ProfileSummary = JSONParsed<ServerProfileSummary>;
export type RoomConfig = JSONParsed<ServerRoomConfig>;
export type RoomGameLog = JSONParsed<ServerRoomGameLog>;
export type RoomInfo = JSONParsed<ServerRoomInfo>;
export type SSEInitialized = JSONParsed<ServerSSEInitialized>;
export type UserCreateRoomResult = JSONParsed<ServerUserCreateRoomResult>;
export type UserInfo = JSONParsed<ServerUserInfo>;

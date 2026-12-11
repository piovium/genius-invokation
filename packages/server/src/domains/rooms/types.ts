// Copyright (C) 2024-2025 Guyutongxue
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

import type { GameConfig } from "@gi-tcg/core";
import { type } from "arktype";
import {
  asDeckId,
  type GuestId,
  type PlayerId,
  type RoomId,
  type UserId,
} from "../../infra/ids.ts";
import { unicodeLength } from "../../infra/http.ts";
import type { SSEPayloadType } from "../../protocol.ts";
import { deckSchema, type VerifiedDeck } from "../decks/verify.ts";
import type { ProfileSummary } from "../profiles/types.ts";

const deckIdField = type("1 <= number.integer <= 2147483647").pipe(asDeckId);

export const createRoomSchema = type({
  "hostFirst?": "boolean",
  "profileId?": "string",
  "initTotalActionTime?": "0 <= number <= 300",
  "rerollTime?": "25 <= number <= 300",
  "roundTotalActionTime?": "0 <= number <= 300",
  "actionTime?": "25 <= number <= 300",
  "randomSeed?": "0 <= number <= 2147483546",
  "watchable?": "boolean",
  "private?": "boolean",
  "allowGuest?": "boolean",
});

export const userCreateRoomSchema = createRoomSchema.merge({
  hostDeckId: deckIdField,
});

export const guestJoinRoomSchema = type({
  name: unicodeLength(1, 64),
  deck: deckSchema,
  "avatarUrl?": unicodeLength(1, 256).or("null"),
});

export const guestCreateRoomSchema =
  createRoomSchema.merge(guestJoinRoomSchema);

export const userJoinRoomSchema = type({
  deckId: deckIdField,
});

export const playerActionResponseSchema = type({
  id: "number.integer",
  response: "string.base64",
});

export type CreateRoomParams = typeof createRoomSchema.infer;
export type UserCreateRoomParams = typeof userCreateRoomSchema.infer;
export type GuestJoinRoomParams = typeof guestJoinRoomSchema.infer;
export type GuestCreateRoomParams = typeof guestCreateRoomSchema.infer;
export type PlayerActionResponse = typeof playerActionResponseSchema.infer;

export interface RoomConfig extends Partial<GameConfig> {
  initTotalActionTime: number;
  rerollTime: number;
  roundTotalActionTime: number;
  actionTime: number;
  watchable: boolean;
  private: boolean;
  allowGuest: boolean;
  profile: ProfileSummary;
}

export interface CreateRoomConfig extends RoomConfig {
  hostWho: 0 | 1;
}

export type PlayerInfo = (
  | {
      isGuest: true;
      id: GuestId;
    }
  | {
      isGuest: false;
      id: UserId;
    }
) & {
  name: string;
  deck: VerifiedDeck;
  avatarUrl?: string | null;
};

export interface RpcTimer {
  current: number;
  total: number;
}

export interface SSEWaiting {
  type: "waiting";
}

export interface SSEPing {
  type: "ping";
}

export interface SSEInitialized {
  type: "initialized";
  profile: ProfileSummary;
  who: 0 | 1;
  config: RoomConfig;
  myPlayerInfo: PlayerInfo;
  oppPlayerInfo: PlayerInfo;
}

export interface SSENotification {
  type: "notification";
  data: string;
}

export interface SSEError {
  type: "error";
  message: string;
}

export interface SSEClosed {
  type: "closed";
}

export interface SSERpcData {
  id: number;
  timer: RpcTimer;
  request: string;
}

export interface SSERpc {
  type: "rpc";
  /** The current RPC request. `null` means that the previous RPC has ended. */
  data: SSERpcData | null;
}

export interface SSEOppRpc {
  type: "oppRpc";
  oppTimer: RpcTimer | null;
}

export type SSEPayload =
  | SSEPing
  | SSERpc
  | SSEWaiting
  | SSEInitialized
  | SSENotification
  | SSEOppRpc
  | SSEError
  | SSEClosed;

type AssertExact<A, B> = [Exclude<A, B>, Exclude<B, A>] extends [never, never]
  ? true
  : never;
const _assertSsePayloadTypes: AssertExact<SSEPayload["type"], SSEPayloadType> =
  true;
void _assertSsePayloadTypes;

export type RoomStatus = "waiting" | "playing" | "finished";

export interface RoomInfo {
  id: RoomId;
  profile: ProfileSummary;
  config: RoomConfig;
  status: RoomStatus;
  watchable: boolean;
  players: PlayerInfo[];
}

export interface UserCreateRoomResult {
  room: RoomInfo;
}

export interface GuestCreateRoomResult {
  accessToken: string;
  playerId: GuestId;
  room: RoomInfo;
}

export type CreateRoomResult = UserCreateRoomResult | GuestCreateRoomResult;

export interface GuestJoinRoomResult {
  accessToken: string;
  playerId: GuestId;
}

export type JoinRoomResult = GuestJoinRoomResult | null;

export type { GuestId, PlayerId, RoomId };

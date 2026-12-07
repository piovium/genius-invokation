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
import { z } from "zod";
import { deckSchema, type VerifiedDeck } from "../decks/verify.ts";
import { unicodeLength } from "../http.ts";
import { asDeckId, type GuestId, type PlayerId, type RoomId, type UserId } from "../ids.ts";
import type { ProfileSummary } from "../profiles/types.ts";

export const createRoomSchema = z.object({
  hostFirst: z.boolean().optional(),
  profileId: z.string().optional(),
  initTotalActionTime: z.number().min(0).max(300).optional(),
  rerollTime: z.number().min(25).max(300).optional(),
  roundTotalActionTime: z.number().min(0).max(300).optional(),
  actionTime: z.number().min(25).max(300).optional(),
  randomSeed: z.number().min(0).max(2147483546).optional(),
  watchable: z.boolean().optional(),
  private: z.boolean().optional(),
  allowGuest: z.boolean().optional(),
});

export const userCreateRoomSchema = createRoomSchema.extend({
  hostDeckId: z.number().int().transform(asDeckId),
});

export const guestJoinRoomSchema = z.object({
  name: unicodeLength(1, 64),
  deck: deckSchema,
  avatarUrl: unicodeLength(1, 256).nullable().optional(),
});

export const guestCreateRoomSchema = createRoomSchema.extend(
  guestJoinRoomSchema.shape,
);

export const userJoinRoomSchema = z.object({
  deckId: z.number().int().transform(asDeckId),
});

export const playerActionResponseSchema = z.object({
  id: z.number().int(),
  response: z.base64(),
});

export type CreateRoomParams = z.infer<typeof createRoomSchema>;
export type UserCreateRoomParams = z.infer<typeof userCreateRoomSchema>;
export type GuestJoinRoomParams = z.infer<typeof guestJoinRoomSchema>;
export type GuestCreateRoomParams = z.infer<typeof guestCreateRoomSchema>;
export type PlayerActionResponse = z.infer<typeof playerActionResponseSchema>;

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
  config: RoomConfig | null;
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

export interface SSERpc {
  type: "rpc";
  /** The current RPC request. `null` means that the previous RPC has ended. */
  data: {
    id: number;
    timer: RpcTimer;
    request: string;
  } | null;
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
  | SSEError;

export type RoomStatus = "waiting" | "playing" | "finished";

export interface RoomInfo {
  id: RoomId;
  profile: ProfileSummary;
  config: RoomConfig;
  status: RoomStatus;
  watchable: boolean;
  players: PlayerInfo[];
}

export type { PlayerId, RoomId };

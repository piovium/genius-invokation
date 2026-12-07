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
import type { VerifiedDeck } from "../decks/verify";
import type { GuestId, PlayerId, RoomId, UserId } from "../ids";
import type { ProfileSummary } from "../profiles/types";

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

export interface PlayerActionResponse {
  id: number;
  response: string;
}

export type { PlayerId, RoomId };

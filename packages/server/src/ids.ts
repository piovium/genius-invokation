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

import { createId as createCuid, isCuid } from "@paralleldrive/cuid2";

declare const UserIdBrand: unique symbol;
declare const GuestIdBrand: unique symbol;
declare const DeckIdBrand: unique symbol;
declare const GameIdBrand: unique symbol;
declare const RoomIdBrand: unique symbol;

export type UserId = number & { readonly [UserIdBrand]: true };
export type GuestId = string & { readonly [GuestIdBrand]: true };
export type DeckId = number & { readonly [DeckIdBrand]: true };
export type GameId = number & { readonly [GameIdBrand]: true };
export type RoomId = number & { readonly [RoomIdBrand]: true };
export type PlayerId = UserId | GuestId;

export function asUserId(id: number): UserId {
  return id as UserId;
}

export function asDeckId(id: number): DeckId {
  return id as DeckId;
}

export function asGameId(id: number): GameId {
  return id as GameId;
}

export function asRoomId(id: number): RoomId {
  return id as RoomId;
}

export function createGuestId(): GuestId {
  return `guest-${createCuid()}` as GuestId;
}

export function isGuestId(id: unknown): id is GuestId {
  if (typeof id !== "string") {
    return false;
  }
  const [tag, cuid] = id.split("-");
  return (
    tag === "guest" &&
    typeof cuid === "string" &&
    cuid.length > 0 &&
    isCuid(cuid)
  );
}

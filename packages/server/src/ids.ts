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

declare const BrandSymbol: unique symbol;
type Brand<T, B extends string> = T & { readonly [BrandSymbol]: B };

export type UserId = Brand<number, "UserId">;
export type GuestId = Brand<string, "GuestId">;
export type DeckId = Brand<number, "DeckId">;
export type GameId = Brand<number, "GameId">;
export type RoomId = Brand<number, "RoomId">;
export type PlayerId = UserId | GuestId;

export const asUserId = (id: number) => id as UserId;
export const asDeckId = (id: number) => id as DeckId;
export const asGameId = (id: number) => id as GameId;
export const asRoomId = (id: number) => id as RoomId;
export const createGuestId = () => `guest-${createCuid()}` as GuestId;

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

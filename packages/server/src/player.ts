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

import { createId as createCuid, isCuid } from "@paralleldrive/cuid2";

export type PlayerIdentity =
  | { kind: "user"; id: number }
  | { kind: "guest"; id: `guest-${string}`; avatarUrl?: string | null }
  | { kind: "bot"; id: `bot-${string}`; botId: number };

export type PlayerId = PlayerIdentity["id"];

export function createPlayerId<K extends "guest" | "bot">(kind: K) {
  return `${kind}-${createCuid()}` as const;
}

export function matchesPlayerId<K extends "guest" | "bot">(
  id: unknown,
  kind: K,
): id is `${K}-${string}` {
  return (
    typeof id === "string" &&
    id.startsWith(`${kind}-`) &&
    isCuid(id.slice(kind.length + 1))
  );
}

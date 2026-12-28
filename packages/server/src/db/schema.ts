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

import {
  pgTable,
  integer,
  serial,
  text,
  timestamp,
  jsonb,
  primaryKey,
  foreignKey,
} from "drizzle-orm/pg-core";
import type { Profile } from "../profiles/types.ts";

// Preserve Prisma's physical names, timestamp precision and referential actions.
const createdAt = () =>
  timestamp("createdAt", { precision: 3 }).notNull().defaultNow();
export const users = pgTable("User", {
  id: integer().primaryKey(),
  name: text(),
  chessboardColor: text(),
  ghToken: text(),
  createdAt: createdAt(),
});
export const games = pgTable("Game", {
  id: serial().primaryKey(),
  coreVersion: text().notNull(),
  gameVersion: text().notNull(),
  data: jsonb().notNull(),
  profile: jsonb().$type<Profile>(),
  winnerId: integer(),
  createdAt: createdAt(),
});
export const playersOnGames = pgTable(
  "PlayerOnGames",
  {
    playerId: integer().notNull(),
    gameId: integer().notNull(),
    who: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.playerId, table.gameId] }),
    foreignKey({
      name: "PlayerOnGames_playerId_fkey",
      columns: [table.playerId],
      foreignColumns: [users.id],
    })
      .onDelete("restrict")
      .onUpdate("cascade"),
    foreignKey({
      name: "PlayerOnGames_gameId_fkey",
      columns: [table.gameId],
      foreignColumns: [games.id],
    })
      .onDelete("restrict")
      .onUpdate("cascade"),
  ],
);
export const decks = pgTable(
  "Deck",
  {
    id: serial().primaryKey(),
    name: text().notNull(),
    characters: jsonb().$type<number[]>().notNull(),
    cards: jsonb().$type<number[]>().notNull(),
    requiredVersion: integer().notNull(),
    ownerUserId: integer().notNull(),
    createdAt: createdAt(),
    // Application-side default/update, matching Prisma @updatedAt (no DB default).
    updatedAt: timestamp("updatedAt", { precision: 3 })
      .notNull()
      .$defaultFn(() => new Date())
      .$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({
      name: "Deck_ownerUserId_fkey",
      columns: [table.ownerUserId],
      foreignColumns: [users.id],
    })
      .onDelete("restrict")
      .onUpdate("cascade"),
  ],
);
export type Deck = typeof decks.$inferSelect;
export type Game = typeof games.$inferSelect;
export type PlayerOnGames = typeof playersOnGames.$inferSelect;

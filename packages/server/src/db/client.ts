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

import { drizzle } from "drizzle-orm/node-postgres";
import type { PgAsyncDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import pg from "pg";
import type { ServerConfig } from "../config.ts";

export type Database = PgAsyncDatabase<PgQueryResultHKT>;

export interface DatabaseClient extends AsyncDisposable {
  readonly db: Database;
}

export async function createDatabase(
  config: ServerConfig,
): Promise<DatabaseClient> {
  const client = await connectDatabase(config);
  await client.db.execute(sql`select 1`);
  return client;
}

async function connectDatabase(config: ServerConfig): Promise<DatabaseClient> {
  if (config.database.url) {
    const pool = new pg.Pool({
      connectionString: config.database.url,
      max: config.database.connectionLimit,
    });
    return {
      db: drizzle({ client: pool }),
      [Symbol.asyncDispose]: () => pool.end(),
    };
  }
  if (!config.isProduction) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
    const pglite = new PGlite(config.database.pgliteDataDir);
    return {
      db: drizzlePglite({ client: pglite }),
      [Symbol.asyncDispose]: () => pglite.close(),
    };
  }
  throw new Error("DATABASE_URL is not set");
}

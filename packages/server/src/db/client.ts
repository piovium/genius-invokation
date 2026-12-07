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

import path from "node:path";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { PgAsyncDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import pg from "pg";
import type { ServerEnv } from "../env.ts";

export type Database = PgAsyncDatabase<PgQueryResultHKT>;

export interface DatabaseHandle extends AsyncDisposable {
  readonly db: Database;
}

export async function connectDatabase(env: ServerEnv): Promise<DatabaseHandle> {
  const { db, close } = await openConnection(env);
  try {
    await db.execute(sql`select 1`);
  } catch (error) {
    await close();
    throw error;
  }
  return {
    db,
    [Symbol.asyncDispose]: close,
  };
}

async function openConnection(
  env: ServerEnv,
): Promise<{ db: Database; close: () => Promise<void> }> {
  if (env.databaseUrl) {
    const pool = new pg.Pool({
      connectionString: env.databaseUrl,
      max: env.databaseConnectionLimit,
    });
    return {
      db: drizzle({ client: pool }),
      close: () => pool.end(),
    };
  }
  if (!env.isProduction) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
    const client = new PGlite(
      env.pgliteDataDir ?? path.resolve(import.meta.dirname, "../../.pglite"),
    );
    return {
      db: drizzlePglite({ client }),
      close: () => client.close(),
    };
  }
  throw new Error("DATABASE_URL is not set");
}

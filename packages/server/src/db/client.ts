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

import path from "node:path";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import type { PgAsyncDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import pg from "pg";

export type Database = PgAsyncDatabase<PgQueryResultHKT>;

export interface DatabaseOptions {
  url?: string;
  connectionLimit?: number;
  pgliteDataDir?: string;
  isProduction: boolean;
}

export interface DatabaseClient extends AsyncDisposable {
  readonly db: Database;
}

const DEFAULT_PGLITE_DIR = path.resolve(import.meta.dirname, "../../.pglite");

export async function createDatabase(
  options: DatabaseOptions,
): Promise<DatabaseClient> {
  const client = await connectDatabase(options);
  await client.db.execute(sql`select 1`);
  return client;
}

export async function migrateDatabase(
  options: DatabaseOptions,
  migrationsFolder: string,
) {
  if (options.url) {
    const pool = new pg.Pool({ connectionString: options.url, max: 1 });
    try {
      await migratePg(drizzle({ client: pool }), { migrationsFolder });
    } finally {
      await pool.end();
    }
    return;
  }
  if (!options.isProduction) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
    const { migrate: migratePglite } =
      await import("drizzle-orm/pglite/migrator");
    const pglite = new PGlite(options.pgliteDataDir ?? DEFAULT_PGLITE_DIR);
    try {
      await migratePglite(drizzlePglite({ client: pglite }), {
        migrationsFolder,
      });
    } finally {
      await pglite.close();
    }
    return;
  }
  throw new Error(
    "DATABASE_URL is required (or PGLITE_DATA_DIR for local development)",
  );
}

async function connectDatabase(
  options: DatabaseOptions,
): Promise<DatabaseClient> {
  if (options.url) {
    const pool = new pg.Pool({
      connectionString: options.url,
      max: options.connectionLimit,
    });
    return {
      db: drizzle({ client: pool }),
      [Symbol.asyncDispose]: () => pool.end(),
    };
  }
  if (!options.isProduction) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
    const pglite = new PGlite(options.pgliteDataDir ?? DEFAULT_PGLITE_DIR);
    return {
      db: drizzlePglite({ client: pglite }),
      [Symbol.asyncDispose]: () => pglite.close(),
    };
  }
  throw new Error("DATABASE_URL is not set");
}

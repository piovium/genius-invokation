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

interface DatabaseOptions {
  url?: string;
  connectionLimit?: number;
  pgliteDataDir?: string;
  isProduction: boolean;
}

interface DatabaseClient extends AsyncDisposable {
  readonly db: Database;
}

const DEFAULT_PGLITE_DIR = path.resolve(import.meta.dirname, "../../.pglite");

export async function createDatabase(
  options: DatabaseOptions,
): Promise<DatabaseClient> {
  await using disposeStack = new AsyncDisposableStack();
  let db: Database;
  if (options.url) {
    const pool = new pg.Pool({
      connectionString: options.url,
      max: options.connectionLimit,
    });
    disposeStack.defer(() => pool.end());
    db = drizzle({ client: pool });
  } else if (!options.isProduction) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
    const pglite = new PGlite(options.pgliteDataDir ?? DEFAULT_PGLITE_DIR);
    disposeStack.defer(() => pglite.close());
    db = drizzlePglite({ client: pglite });
  } else {
    throw new Error("DATABASE_URL is not set");
  }
  await db.execute(sql`select 1`);
  const ownedStack = disposeStack.move();
  return {
    db,
    [Symbol.asyncDispose]: () => ownedStack.disposeAsync(),
  };
}

export async function migrateDatabase(
  options: DatabaseOptions,
  migrationsFolder: string,
) {
  await using disposeStack = new AsyncDisposableStack();
  if (options.url) {
    const pool = new pg.Pool({ connectionString: options.url, max: 1 });
    disposeStack.defer(() => pool.end());
    await migratePg(drizzle({ client: pool }), { migrationsFolder });
    return;
  }
  if (!options.isProduction) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
    const { migrate: migratePglite } =
      await import("drizzle-orm/pglite/migrator");
    const pglite = new PGlite(options.pgliteDataDir ?? DEFAULT_PGLITE_DIR);
    disposeStack.defer(() => pglite.close());
    await migratePglite(drizzlePglite({ client: pglite }), {
      migrationsFolder,
    });
    return;
  }
  throw new Error(
    "DATABASE_URL is required (or PGLITE_DATA_DIR for local development)",
  );
}

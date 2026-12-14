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

const DEFAULT_PGLITE_DIR = path.resolve(import.meta.dirname, "../../.pglite");

async function connectDatabase(
  options: DatabaseOptions,
  disposeStack: AsyncDisposableStack,
): Promise<Database> {
  if (options.url) {
    const pool = disposeStack.adopt(
      new pg.Pool({
        connectionString: options.url,
        max: options.connectionLimit,
      }),
      (client) => client.end(),
    );
    return drizzle({ client: pool });
  }
  if (!options.isProduction) {
    const [{ PGlite }, { drizzle: drizzlePglite }] = await Promise.all([
      import("@electric-sql/pglite"),
      import("drizzle-orm/pglite"),
    ]);
    const pglite = disposeStack.use(
      new PGlite(options.pgliteDataDir ?? DEFAULT_PGLITE_DIR),
    );
    return drizzlePglite({ client: pglite });
  }
  throw new Error("DATABASE_URL is not set");
}

export async function createDatabase(options: DatabaseOptions) {
  await using disposeStack = new AsyncDisposableStack();
  const db = await connectDatabase(options, disposeStack);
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
  if (options.url) {
    await using disposeStack = new AsyncDisposableStack();
    const pool = disposeStack.adopt(
      new pg.Pool({ connectionString: options.url, max: 1 }),
      (client) => client.end(),
    );
    await migratePg(drizzle({ client: pool }), { migrationsFolder });
    return;
  }
  if (!options.isProduction) {
    const [{ PGlite }, { drizzle: drizzlePglite }, { migrate: migratePglite }] =
      await Promise.all([
        import("@electric-sql/pglite"),
        import("drizzle-orm/pglite"),
        import("drizzle-orm/pglite/migrator"),
      ]);
    await using pglite = new PGlite(
      options.pgliteDataDir ?? DEFAULT_PGLITE_DIR,
    );
    await migratePglite(drizzlePglite({ client: pglite }), {
      migrationsFolder,
    });
    return;
  }
  throw new Error(
    "DATABASE_URL is required (or PGLITE_DATA_DIR for local development)",
  );
}

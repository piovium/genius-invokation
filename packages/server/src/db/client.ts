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

import console from "node:console";
import path from "node:path";
import { sql } from "drizzle-orm";
import type { PgAsyncDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

export type Database = PgAsyncDatabase<PgQueryResultHKT>;

export interface DatabaseHandle extends AsyncDisposable {
  readonly db: Database;
}

export interface DatabaseTarget {
  readonly databaseUrl: string | null;
  readonly databaseConnectionLimit?: number;
  readonly isProduction: boolean;
  readonly pgliteDataDir?: string;
}

export async function connectDatabase(
  env: DatabaseTarget,
): Promise<DatabaseHandle> {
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

export async function runMigrations(
  target: DatabaseTarget,
  migrationsFolder = path.resolve(import.meta.dirname, "../../drizzle"),
): Promise<void> {
  if (target.databaseUrl) {
    const [{ drizzle }, { migrate }, { default: pg }] = await Promise.all([
      import("drizzle-orm/node-postgres"),
      import("drizzle-orm/node-postgres/migrator"),
      import("pg"),
    ]);
    const pool = new pg.Pool({ connectionString: target.databaseUrl, max: 1 });
    await using stack = new AsyncDisposableStack();
    stack.defer(() => pool.end());
    await migrate(drizzle({ client: pool }), { migrationsFolder });
    return;
  }
  if (!target.isProduction) {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await using handle = await openPglite(target.pgliteDataDir);
    await migrate(handle.db, { migrationsFolder });
    return;
  }
  throw new Error(
    "DATABASE_URL is required (or PGLITE_DATA_DIR for local development)",
  );
}

async function openPglite(pgliteDataDir?: string) {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const client = new PGlite(
    pgliteDataDir ?? path.resolve(import.meta.dirname, "../../.pglite"),
  );
  return {
    db: drizzle({ client }),
    close: () => client.close(),
    [Symbol.asyncDispose]: () => client.close(),
  };
}

async function openConnection(
  env: DatabaseTarget,
): Promise<{ db: Database; close: () => Promise<void> }> {
  if (env.databaseUrl) {
    const [{ drizzle }, { default: pg }] = await Promise.all([
      import("drizzle-orm/node-postgres"),
      import("pg"),
    ]);
    const pool = new pg.Pool({
      connectionString: env.databaseUrl,
      max: env.databaseConnectionLimit,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
    });
    // Swallow idle disconnect errors on the pool emitter so cloud Postgres resets do not crash Node.
    pool.on("error", (error) => {
      console.error("Unexpected PostgreSQL pool error:", error);
    });
    return {
      db: drizzle({ client: pool }),
      close: () => pool.end(),
    };
  }
  if (!env.isProduction) {
    const handle = await openPglite(env.pgliteDataDir);
    return {
      db: handle.db,
      close: handle.close,
    };
  }
  throw new Error("DATABASE_URL is not set");
}

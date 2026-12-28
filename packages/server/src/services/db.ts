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

export type Database = PgAsyncDatabase<PgQueryResultHKT>;

export class DbService implements AsyncDisposable {
  readonly db: Database;
  private readonly resources: AsyncDisposableStack;

  private constructor(db: Database, resources: AsyncDisposableStack) {
    this.db = db;
    this.resources = resources;
  }

  static async create() {
    await using resources = new AsyncDisposableStack();
    const url = process.env.DATABASE_URL;
    const connectionLimit = Number(process.env.DATABASE_CONNECTION_LIMIT);
    const dataDir = process.env.PGLITE_DATA_DIR;

    let db: Database;
    if (url) {
      const pool = new pg.Pool({
        connectionString: url,
        max:
          Number.isInteger(connectionLimit) && connectionLimit > 0
            ? connectionLimit
            : undefined,
      });
      resources.defer(() => pool.end());
      db = drizzle({ client: pool });
    } else if (process.env.NODE_ENV !== "production") {
      const { PGlite } = await import("@electric-sql/pglite");
      const { drizzle } = await import("drizzle-orm/pglite");
      const client = new PGlite(dataDir);
      resources.defer(() => client.close());
      db = drizzle({ client });
    } else {
      throw new Error("DATABASE_URL is not set");
    }
    await db.execute(sql`select 1`);
    return new DbService(db, resources.move());
  }

  [Symbol.asyncDispose]() {
    return this.resources.disposeAsync();
  }
}

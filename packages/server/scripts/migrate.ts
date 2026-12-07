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
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const migrationsFolder = path.resolve(import.meta.dirname, "../drizzle");
await using stack = new AsyncDisposableStack();

if (process.env.DATABASE_URL) {
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 1,
  });
  stack.defer(() => pool.end());
  await migrate(drizzle({ client: pool }), { migrationsFolder });
} else if (process.env.NODE_ENV !== "production") {
  const dataDir =
    process.env.PGLITE_DATA_DIR ||
    path.resolve(import.meta.dirname, "../.pglite");
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
  const { migrate: migratePglite } = await import(
    "drizzle-orm/pglite/migrator"
  );
  const client = new PGlite(dataDir);
  stack.defer(() => client.close());
  await migratePglite(drizzlePglite({ client }), { migrationsFolder });
} else {
  throw new Error(
    "DATABASE_URL is required (or PGLITE_DATA_DIR for local development)",
  );
}

import { drizzle } from "drizzle-orm/node-postgres";
import type { PgAsyncDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import pg from "pg";

export type Database = PgAsyncDatabase<PgQueryResultHKT>;

export class DbService implements AsyncDisposable {
  private constructor(
    readonly db: Database,
    private readonly resources: AsyncDisposableStack,
  ) {}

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

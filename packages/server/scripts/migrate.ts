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

import { existsSync } from "node:fs";
import path from "node:path";
import { migrateDatabase } from "../src/db/client.ts";

const envPath = path.resolve(import.meta.dirname, "../.env");
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

await migrateDatabase(
  {
    url: process.env.DATABASE_URL,
    pgliteDataDir: process.env.PGLITE_DATA_DIR,
    isProduction: process.env.NODE_ENV === "production",
  },
  path.resolve(import.meta.dirname, "../drizzle"),
);

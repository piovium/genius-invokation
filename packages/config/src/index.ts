// Copyright (C) 2024-2025 Guyutongxue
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
// along with this program.  If not, see <http://www.gnu.org/licenses/>.

/// <reference types="./env.d.ts" />

/** Toggle this when editing beta version. */
export const IS_BETA = false;

export const BETA_VERSION = "v9999.0.0-beta";

if (!("env" in import.meta) && "process" in globalThis) {
  Object.defineProperty(import.meta, "env", {
    value: (globalThis as any).process.env,
  });
}

export const SERVER_BASE_URL = new URL(
  import.meta.env?.SERVER_BASE_URL || "https://play.piovium.org/",
);

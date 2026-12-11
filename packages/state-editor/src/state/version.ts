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
// along with this program.  If not, see <http://www.gnu.org/licenses/>.

import { VERSIONS, type GameData, type Version } from "@gi-tcg/core";
import getData from "@gi-tcg/data";

export interface ResolvedSnapshotVersion {
  readonly version: string | undefined;
  readonly supportedVersion: Version | undefined;
  readonly versionWarning: string | undefined;
  readonly data: GameData;
}

export function normalizeGameVersion(raw: string): string {
  return raw.replace(/^official\//, "");
}

export function resolveSnapshotGameData(
  rawVersion: string | undefined,
  fallbackData: GameData,
): ResolvedSnapshotVersion {
  const normalized = rawVersion ? normalizeGameVersion(rawVersion) : undefined;
  const supported =
    typeof normalized === "string" &&
    (VERSIONS as readonly string[]).includes(normalized)
      ? (normalized as Version)
      : undefined;
  return {
    version: normalized,
    supportedVersion: supported,
    versionWarning: normalized && !supported ? normalized : undefined,
    data: supported ? getData(supported) : fallbackData,
  };
}

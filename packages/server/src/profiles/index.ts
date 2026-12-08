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

import { IS_BETA } from "@gi-tcg/config";
import { CURRENT_VERSION, VERSIONS } from "@gi-tcg/core";
import { Hono } from "hono";
import { DomainError } from "../errors.ts";
import { loadPresets, officialProfile } from "./compiler.ts";
import type { CompiledProfile } from "./types.ts";

export class ProfileRegistry {
  readonly defaultProfileId = `official/${CURRENT_VERSION}`;
  private readonly profiles: ReadonlyMap<string, CompiledProfile>;

  private constructor(profiles: ReadonlyMap<string, CompiledProfile>) {
    this.profiles = profiles;
  }

  static async load(): Promise<ProfileRegistry> {
    const profiles = new Map<string, CompiledProfile>();
    for (const version of VERSIONS) {
      const compiled = officialProfile(version);
      profiles.set(compiled.profile.id, compiled);
    }
    if (!IS_BETA) {
      // Beta server does not maintain old_versions, so preset loading would mismatch.
      for (const compiled of await loadPresets(
        new URL("../../presets/", import.meta.url),
        { recursive: true },
      )) {
        profiles.set(compiled.profile.id, compiled);
      }
    }
    return new ProfileRegistry(profiles);
  }

  get(id = this.defaultProfileId): CompiledProfile {
    const profile = this.profiles.get(id);
    if (!profile) {
      throw new DomainError("not_found", `Profile ${id} not found`);
    }
    return profile;
  }

  list() {
    return {
      defaultProfileId: this.defaultProfileId,
      profiles: this.profiles
        .values()
        .map(({ summary }) => summary)
        .toArray(),
    };
  }
}

export function createProfilesRoutes(profiles: ProfileRegistry) {
  return new Hono()
    .get("/", (c) => c.json(profiles.list()))
    .get("/:id", (c) => {
      const {
        profile: { assets },
        summary,
      } = profiles.get(c.req.param("id"));
      return c.json({ ...summary, assets });
    });
}

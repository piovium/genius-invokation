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

import { CURRENT_VERSION, VERSIONS } from "@gi-tcg/core";
import { officialProfile } from "../profiles/compiler.ts";
import type { CompiledProfile } from "../profiles/types.ts";
import { NotFoundException } from "../errors.ts";
import { IS_BETA } from "@gi-tcg/config";

export class ProfilesService implements AsyncDisposable {
  readonly defaultProfileId = `official/${CURRENT_VERSION}`;

  private readonly profiles: Map<string, CompiledProfile>;

  private constructor(profiles: Map<string, CompiledProfile>) {
    this.profiles = profiles;
  }

  static async create() {
    const profiles = VERSIONS.map(officialProfile);
    if (!IS_BETA) {
      profiles.push(...(await import("../profiles/builtin.ts")).presets);
    }
    return new ProfilesService(
      new Map(profiles.map((profile) => [profile.summary.id, profile])),
    );
  }

  async [Symbol.asyncDispose]() {
    this.profiles.clear();
  }

  get(id = this.defaultProfileId) {
    const profile = this.profiles.get(id);
    if (!profile) {
      throw new NotFoundException(`Profile ${id} not found`);
    }
    return profile;
  }
  list() {
    return {
      defaultProfileId: this.defaultProfileId,
      profiles: [...this.profiles.values()].map(({ summary }) => summary),
    };
  }
}

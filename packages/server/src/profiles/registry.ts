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
import { CURRENT_VERSION, VERSIONS, type Version } from "@gi-tcg/core";
import getData from "@gi-tcg/data";
import { Hono } from "hono";
import { httpError } from "../http.ts";
import {
  loadPresets,
  officialProfile,
  officialProfileMeta,
} from "./compiler.ts";
import type { CompiledProfile, Profile, ProfileSummary } from "./types.ts";

const HISTORICAL_OFFICIAL_CACHE_LIMIT = 4;

interface ProfileMeta {
  readonly profile: Profile;
  readonly summary: ProfileSummary;
}

export class ProfileRegistry {
  readonly defaultProfileId = `official/${CURRENT_VERSION}`;
  readonly #metadata: Map<string, ProfileMeta>;
  readonly #pinned: Map<string, CompiledProfile>;
  readonly #lazyOfficialVersions: Map<string, Version>;
  readonly #officialCache = new Map<string, CompiledProfile>();

  private constructor(
    metadata: Map<string, ProfileMeta>,
    pinned: Map<string, CompiledProfile>,
    lazyOfficialVersions: Map<string, Version>,
  ) {
    this.#metadata = metadata;
    this.#pinned = pinned;
    this.#lazyOfficialVersions = lazyOfficialVersions;
  }

  static async load(): Promise<ProfileRegistry> {
    const metadata = new Map<string, ProfileMeta>();
    const pinned = new Map<string, CompiledProfile>();
    const lazyOfficialVersions = new Map<string, Version>();

    // 启动时仅常驻当前正式版本与 presets；历史官方版本保留轻量元数据，按需编译并做 LRU 限制
    for (const version of VERSIONS) {
      if (version === CURRENT_VERSION) {
        const compiled = officialProfile(version);
        metadata.set(compiled.profile.id, {
          profile: compiled.profile,
          summary: compiled.summary,
        });
        pinned.set(compiled.profile.id, compiled);
      } else {
        const meta = officialProfileMeta(version);
        metadata.set(meta.profile.id, meta);
        lazyOfficialVersions.set(meta.profile.id, version);
      }
    }
    if (!IS_BETA) {
      // beta 服不维护 old_versions，加载 presets 会 mismatch
      for (const compiled of await loadPresets(
        new URL("../../presets/", import.meta.url),
        { recursive: true },
      )) {
        metadata.set(compiled.profile.id, {
          profile: compiled.profile,
          summary: compiled.summary,
        });
        pinned.set(compiled.profile.id, compiled);
        lazyOfficialVersions.delete(compiled.profile.id);
      }
    }
    return new ProfileRegistry(metadata, pinned, lazyOfficialVersions);
  }

  getMeta(id = this.defaultProfileId): ProfileMeta {
    const meta = this.#metadata.get(id);
    if (!meta) {
      throw httpError(404, `Profile ${id} not found`);
    }
    return meta;
  }

  get(id = this.defaultProfileId): CompiledProfile {
    const pinned = this.#pinned.get(id);
    if (pinned) {
      return pinned;
    }
    const cached = this.#officialCache.get(id);
    if (cached) {
      this.#officialCache.delete(id);
      this.#officialCache.set(id, cached);
      return cached;
    }
    const version = this.#lazyOfficialVersions.get(id);
    const meta = this.#metadata.get(id);
    if (!version || !meta) {
      throw httpError(404, `Profile ${id} not found`);
    }
    const compiled: CompiledProfile = { ...meta, data: getData(version) };
    if (this.#officialCache.size >= HISTORICAL_OFFICIAL_CACHE_LIMIT) {
      const oldestKey = this.#officialCache.keys().next().value;
      if (typeof oldestKey !== "undefined") {
        this.#officialCache.delete(oldestKey);
      }
    }
    this.#officialCache.set(id, compiled);
    return compiled;
  }

  list() {
    return {
      defaultProfileId: this.defaultProfileId,
      profiles: this.#metadata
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
      } = profiles.getMeta(c.req.param("id"));
      return c.json({ ...summary, assets });
    });
}

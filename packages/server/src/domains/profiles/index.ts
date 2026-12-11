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

import { createHash } from "node:crypto";
import { IS_BETA } from "@gi-tcg/config";
import { CURRENT_VERSION, VERSIONS } from "@gi-tcg/core";
import type { Context, TypedResponse } from "hono";
import type { JSONParsed } from "hono/utils/types";
import { DomainError } from "../../infra/errors.ts";
import { apiFactory, etagMatches, rawJsonResponse } from "../../infra/http.ts";
import { loadPresets, officialProfile } from "./compiler.ts";
import type { CompiledProfile, Profile, ProfileSummary } from "./types.ts";

export interface ProfileList {
  readonly defaultProfileId: string;
  readonly profiles: ProfileSummary[];
}

export interface ProfileDetail extends ProfileSummary {
  readonly assets: Profile["assets"];
}

interface CachedJsonPayload {
  readonly json: string;
  readonly etag: string;
}

interface ProfileEntry {
  readonly compiled: CompiledProfile;
  readonly detail: CachedJsonPayload;
}

export class ProfileRegistry {
  readonly defaultProfileId = `official/${CURRENT_VERSION}`;
  private readonly entries: ReadonlyMap<string, ProfileEntry>;
  private readonly serializedList: CachedJsonPayload;

  private constructor(profiles: ReadonlyMap<string, CompiledProfile>) {
    const listJson = JSON.stringify({
      defaultProfileId: this.defaultProfileId,
      profiles: profiles
        .values()
        .map(({ summary }) => summary)
        .toArray(),
    });
    this.serializedList = {
      json: listJson,
      etag: `"${createHash("sha1").update(listJson).digest("hex")}"`,
    };
    this.entries = new Map(
      profiles.entries().map(([id, compiled]) => [
        id,
        {
          compiled,
          detail: {
            json: JSON.stringify({
              ...compiled.summary,
              assets: compiled.profile.assets,
            }),
            etag: `"${compiled.summary.profileHash}"`,
          },
        },
      ]),
    );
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
        new URL("../../../presets/", import.meta.url),
        { recursive: true },
      )) {
        profiles.set(compiled.profile.id, compiled);
      }
    }
    return new ProfileRegistry(profiles);
  }

  private requireEntry(id: string): ProfileEntry {
    const entry = this.entries.get(id);
    if (!entry) {
      throw new DomainError("not_found", `Profile ${id} not found`);
    }
    return entry;
  }

  get(id = this.defaultProfileId): CompiledProfile {
    return this.requireEntry(id).compiled;
  }

  getSerializedList(): CachedJsonPayload {
    return this.serializedList;
  }

  getSerializedDetail(id = this.defaultProfileId): CachedJsonPayload {
    return this.requireEntry(id).detail;
  }
}

function respondCachedJson<T>(
  c: Context,
  payload: CachedJsonPayload,
): Response & TypedResponse<JSONParsed<T>, 200, "json"> {
  c.header("ETag", payload.etag);
  c.header("Cache-Control", "public, max-age=300");
  if (etagMatches(c.req.header("if-none-match"), payload.etag)) {
    return c.body(null, 304) as unknown as Response &
      TypedResponse<JSONParsed<T>, 200, "json">;
  }
  return rawJsonResponse<T>(c, payload.json);
}

export function createProfilesRoutes(profiles: ProfileRegistry) {
  return apiFactory
    .createApp()
    .get("/", (c) =>
      respondCachedJson<ProfileList>(c, profiles.getSerializedList()),
    )
    .get("/:id", (c) =>
      respondCachedJson<ProfileDetail>(
        c,
        profiles.getSerializedDetail(c.req.param("id")),
      ),
    );
}

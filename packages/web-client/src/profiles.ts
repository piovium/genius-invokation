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

import {
  api,
  readJson,
  type ProfileDetail,
  type ProfileList,
  type ProfileSummary,
} from "./api";

export type { ProfileDetail, ProfileList, ProfileSummary };

const details = new Map<string, Promise<ProfileDetail>>();

export function fetchProfile(summary: ProfileSummary): Promise<ProfileDetail> {
  const cached = details.get(summary.profileHash);
  if (cached) {
    return cached;
  }
  const pending = readJson(
    api.profiles[":id"].$get({
      param: { id: encodeURIComponent(summary.id) },
    }),
  ).catch((error) => {
    details.delete(summary.profileHash);
    throw error;
  });
  details.set(summary.profileHash, pending);
  return pending;
}

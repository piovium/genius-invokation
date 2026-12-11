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

export const DEFAULT_URL_STATE_PARAM = "state";
export const V1_PREFIX = "v1.";
export const V0_PREFIX = "v0.";

/** Build a shareable URL containing the encoded state token in the hash fragment. */
export function buildStateShareUrl(
  baseUrl: string,
  token: string,
  param: string = DEFAULT_URL_STATE_PARAM,
): string {
  const url = new URL(baseUrl);
  url.hash = `${encodeURIComponent(param)}=${token}`;
  return url.toString();
}

/** Extract a state token from either a bare token, hash fragment, or full shareable URL. */
export function extractStateTokenFromInput(
  input: string,
  paramNames: readonly string[] = ["state", "editor", "play"],
): string | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.startsWith(V1_PREFIX) || trimmed.startsWith(V0_PREFIX)) {
    return trimmed;
  }
  const hashIndex = trimmed.indexOf("#");
  const fragment =
    hashIndex !== -1
      ? trimmed.slice(hashIndex + 1)
      : trimmed.startsWith("?")
        ? trimmed.slice(1)
        : trimmed;
  if (!fragment.includes("=")) {
    return null;
  }
  const params = new URLSearchParams(fragment);
  return (
    paramNames
      .map((name) => params.get(name)?.trim() ?? "")
      .find(
        (candidate) =>
          candidate.startsWith(V1_PREFIX) || candidate.startsWith(V0_PREFIX),
      ) ?? null
  );
}

/** Read a `#play=...`, `#editor=...`, or `#state=...` entry from a location hash. */
export function readStateHashParam(
  hash: string,
): { readonly mode: "editor" | "play"; readonly token: string } | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw) {
    return null;
  }
  const params = new URLSearchParams(raw);
  const playToken = params.get("play")?.trim();
  if (playToken) {
    return { mode: "play", token: playToken };
  }
  const editorToken = (params.get("editor") ?? params.get("state"))?.trim();
  if (editorToken) {
    return { mode: "editor", token: editorToken };
  }
  return null;
}

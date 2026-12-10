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

import type {
  ApiApp,
  ApiErrorBody,
  DeckVerificationErrorCode,
  PlayerInfo,
  ProfileDetail,
  ProfileList,
  ProfileSummary,
  RoomConfig,
  RoomInfo,
  RoomStatus,
  RpcTimer,
  SSEInitialized,
  SSEPayload,
  SSERpc,
  SSERpcData,
} from "@gi-tcg/server/contract";
import { hc } from "hono/client";
import { BACKEND_BASE_URL } from "./config";

const DEFAULT_TIMEOUT_MS = 15_000;

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
  }
}

function buildAuthHeaders(initHeaders?: HeadersInit): Headers {
  const headers = new Headers(initHeaders);
  if (!headers.has("Authorization")) {
    const accessToken = localStorage.getItem("accessToken");
    if (accessToken) {
      headers.set("Authorization", `Bearer ${accessToken}`);
    }
  }
  return headers;
}

const apiFetch: typeof fetch = (input, init) => {
  const timeoutSignal = AbortSignal.timeout(DEFAULT_TIMEOUT_MS);
  const signal = init?.signal
    ? AbortSignal.any([init.signal, timeoutSignal])
    : timeoutSignal;
  return fetch(input, {
    ...init,
    headers: buildAuthHeaders(init?.headers),
    signal,
  });
};

export const api = hc<ApiApp>(BACKEND_BASE_URL, { fetch: apiFetch });

export async function readApiError(response: Response): Promise<ApiError> {
  const contentType = response.headers.get("Content-Type") ?? "";
  if (contentType.includes("application/json")) {
    const body = (await response
      .json()
      .catch(() => null)) as Partial<ApiErrorBody> | null;
    if (body && typeof body.error === "string" && body.error.length > 0) {
      return new ApiError(response.status, body.error, body.code);
    }
  }
  return new ApiError(
    response.status,
    response.statusText || `HTTP ${response.status}`,
  );
}

interface ResponseLike {
  readonly ok: boolean;
  readonly status: number;
  readonly statusText: string;
  readonly headers: Headers;
}

interface JsonResponseLike<T> extends ResponseLike {
  json(): Promise<T>;
}

export async function readJson<T>(
  responsePromise: Promise<JsonResponseLike<T>>,
): Promise<T> {
  const response = await responsePromise;
  if (!response.ok) {
    throw await readApiError(response as unknown as Response);
  }
  return response.json();
}

export async function assertOk(
  responsePromise: Promise<ResponseLike>,
): Promise<void> {
  const response = await responsePromise;
  if (!response.ok) {
    throw await readApiError(response as unknown as Response);
  }
}

export async function openSseStream(
  url: string | URL,
  signal: AbortSignal,
): Promise<Response> {
  const headers = buildAuthHeaders();
  headers.set("Accept", "text/event-stream");
  const response = await fetch(url, { headers, signal });
  if (!response.ok) {
    throw await readApiError(response);
  }
  return response;
}

export type {
  ApiErrorBody,
  DeckVerificationErrorCode,
  PlayerInfo,
  ProfileDetail,
  ProfileList,
  ProfileSummary,
  RoomConfig,
  RoomInfo,
  RoomStatus,
  RpcTimer,
  SSEInitialized,
  SSEPayload,
  SSERpc,
  SSERpcData,
};

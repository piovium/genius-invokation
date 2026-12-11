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

export const RPC_GRACE_SECONDS = 2;

export const SSE_PAYLOAD_TYPES = [
  "waiting",
  "ping",
  "initialized",
  "notification",
  "error",
  "closed",
  "rpc",
  "oppRpc",
] as const;

export type SSEPayloadType = (typeof SSE_PAYLOAD_TYPES)[number];

const SSE_PAYLOAD_TYPE_SET: ReadonlySet<string> = new Set(SSE_PAYLOAD_TYPES);

export function isSsePayloadType(value: unknown): value is SSEPayloadType {
  return typeof value === "string" && SSE_PAYLOAD_TYPE_SET.has(value);
}

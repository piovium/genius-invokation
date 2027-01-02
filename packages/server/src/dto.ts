// Copyright (C) 2024-2025 Guyutongxue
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

import { type } from "arktype";

const QueryInteger = type("string")
  .pipe((value) => (value.trim() === "" ? Number.NaN : Number(value)))
  .to("number.integer");

// Count Unicode code points, including supplementary characters.
function stringLength(min: number, max: number) {
  return type("string").narrow((value, ctx) => {
    const length = [...value].length;
    return (
      (length >= min && length <= max) ||
      ctx.reject(`a string of ${min}–${max} characters`)
    );
  });
}

export interface PaginationResult<T> {
  count: number;
  data: T[];
}

export const PaginationDto = type({
  "skip?": QueryInteger.to("number > 0"),
  "take?": QueryInteger.to("0 < number <= 100"),
});
export type PaginationDto = typeof PaginationDto.infer;

export const UpdateUserInfoDto = type({
  "+": "reject",
  "chessboardColor?": type(/^#[0-9a-fA-F]{6}$/).or("null"),
  "name?": stringLength(1, 64),
});
export type UpdateUserInfoDto = typeof UpdateUserInfoDto.infer;

export const CreateBotDto = type({
  "+": "reject",
  name: stringLength(1, 64),
  description: stringLength(0, 256),
});
export type CreateBotDto = typeof CreateBotDto.infer;

export const UpdateBotDto = CreateBotDto.partial();
export type UpdateBotDto = typeof UpdateBotDto.infer;

export const QueryBotsDto = PaginationDto.merge({
  scope: "'mine' | 'active'",
  "profileId?": "string",
});
export type QueryBotsDto = typeof QueryBotsDto.infer;

function uniqueIds(items: { id: string }[]) {
  return new Set(items.map(({ id }) => id)).size === items.length;
}

export const BotVariantConfig = type({
  "+": "reject",
  id: "string",
  name: "string",
});
export type BotVariantConfig = typeof BotVariantConfig.infer;

export const BotPresetDeckConfig = type({
  "+": "reject",
  id: "string",
  "name?": "string",
  // A share code encodes exactly 51 bytes, without Base64 padding.
  code: /^[A-Za-z0-9+/]{68}$/,
});
export type BotPresetDeckConfig = typeof BotPresetDeckConfig.infer;

export const BotConfig = type({
  "+": "reject",
  profileIds: "string[] >= 1",
  variants: BotVariantConfig.array().atLeastLength(1).narrow(uniqueIds),
  presetDecks: BotPresetDeckConfig.array().atMostLength(20).narrow(uniqueIds),
  acceptCustomDeck: "boolean = false",
}).narrow(
  (config, ctx) =>
    config.acceptCustomDeck ||
    config.presetDecks.length > 0 ||
    ctx.reject("at least one preset deck when custom decks are disabled"),
);
export type BotConfig = typeof BotConfig.infer;

export const PollBotDto = type({
  "+": "reject",
  "assignable?": "boolean",
  config: BotConfig,
}).or({
  "+": "reject",
  "assignable?": "boolean",
  configHash: "string",
});
export type PollBotDto = typeof PollBotDto.infer;

export const DeckDto = type({
  characters: "(number.integer > 0)[] == 3",
  cards: "(number.integer > 0)[] == 30",
});
export type DeckDto = typeof DeckDto.infer;

export const CreateDeckDto = DeckDto.merge({ name: stringLength(1, 64) });
export type CreateDeckDto = typeof CreateDeckDto.infer;

export const UpdateDeckDto = CreateDeckDto.partial();
export type UpdateDeckDto = typeof UpdateDeckDto.infer;

export const QueryDeckDto = PaginationDto.merge({
  "profileId?": "string",
});
export type QueryDeckDto = typeof QueryDeckDto.infer;

const BotDeckRequest = type({
  "+": "reject",
  kind: "'preset'",
  presetId: "string",
}).or({
  "+": "reject",
  kind: "'custom'",
  code: BotPresetDeckConfig.get("code"),
});
export type BotDeckRequest = typeof BotDeckRequest.infer;

const CreateRoomBotRequest = type({
  "+": "reject",
  id: "number.integer > 0",
  variantId: "string",
  deck: BotDeckRequest,
});
export type CreateRoomBotRequest = typeof CreateRoomBotRequest.infer;

export const HostDeckVisibility = type("'visible' | 'hideCards' | 'hideAll'");
export type HostDeckVisibility = typeof HostDeckVisibility.infer;

export const CreateRoomDto = type({
  "requestBot?": CreateRoomBotRequest,
  "hostFirst?": "boolean",
  "hostDeckVisibility?": HostDeckVisibility,
  "profileId?": "string",
  "initTotalActionTime?": "0 <= number <= 300",
  "rerollTime?": "25 <= number <= 300",
  "roundTotalActionTime?": "0 <= number <= 300",
  "actionTime?": "25 <= number <= 300",
  "randomSeed?": "0 <= number <= 2147483546",
  "watchable?": "boolean",
  "private?": "boolean",
  "allowGuest?": "boolean",
});
export type CreateRoomDto = typeof CreateRoomDto.infer;

export const UserCreateRoomDto = CreateRoomDto.merge({
  hostDeckId: "number.integer",
});
export type UserCreateRoomDto = typeof UserCreateRoomDto.infer;

export const GuestJoinRoomDto = type({
  "turnstileToken?": stringLength(1, 2048),
  name: stringLength(1, 64),
  deck: DeckDto,
  "avatarUrl?": stringLength(1, 256).or("null"),
});
export type GuestJoinRoomDto = typeof GuestJoinRoomDto.infer;

export const GuestCreateRoomDto = CreateRoomDto.merge(GuestJoinRoomDto);
export type GuestCreateRoomDto = typeof GuestCreateRoomDto.infer;

export const UserJoinRoomDto = type({ deckId: "number.integer" });
export type UserJoinRoomDto = typeof UserJoinRoomDto.infer;

export const PlayerActionResponseDto = type({
  id: "number.integer",
  response: "string.base64",
});
export type PlayerActionResponseDto = typeof PlayerActionResponseDto.infer;

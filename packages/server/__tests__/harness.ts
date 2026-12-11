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

import { DEFAULT_ASSETS_MANAGER } from "@gi-tcg/assets-manager";
import { CURRENT_VERSION } from "@gi-tcg/core";
import { expect } from "vitest";
import type { DeckWithDeckModel } from "../src/domains/decks/index.ts";
import type { VerifiedDeck } from "../src/domains/decks/verify.ts";
import { officialProfile } from "../src/domains/profiles/compiler.ts";
import type { SessionClock } from "../src/domains/rooms/player_session.ts";
import type { RoomConfig } from "../src/domains/rooms/types.ts";
import { DomainError } from "../src/infra/errors.ts";

await DEFAULT_ASSETS_MANAGER.prepareForSync();

export const TEST_PROFILE = officialProfile(CURRENT_VERSION);

export const TEST_ROOM_CONFIG: RoomConfig = {
  profile: TEST_PROFILE.summary,
  initTotalActionTime: 45,
  rerollTime: 40,
  roundTotalActionTime: 60,
  actionTime: 25,
  watchable: false,
  private: false,
  allowGuest: true,
};

export const SAMPLE_CARDS = [
  312101, 312101, 312201, 312201, 312301, 312301, 312401, 312401, 312501,
  312501, 312601, 312601, 312701, 312701, 312102, 312102, 312202, 312202,
  312302, 312302, 312402, 312402, 312502, 312502, 312602, 312602, 312702,
  312702, 312001, 312001,
];

export const SAMPLE_DECK = {
  characters: [1208, 2504, 1511],
  cards: SAMPLE_CARDS,
} as VerifiedDeck;

export const SAMPLE_DECK_MODEL: DeckWithDeckModel = {
  id: 1,
  name: "Test Deck",
  characters: SAMPLE_DECK.characters,
  cards: SAMPLE_DECK.cards,
  requiredVersion: 0,
  ownerUserId: 1,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  code: "",
};

export function expectDomainError(
  fn: () => unknown,
  kind: DomainError["kind"],
) {
  try {
    fn();
    expect.unreachable(`Expected DomainError(${kind}) to be thrown`);
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe(kind);
  }
}

export class FakeClock implements SessionClock {
  private currentMs = 0;
  private nextTimerId = 1;
  private readonly timers = new Map<
    number,
    { readonly fireAtMs: number; readonly callback: () => void }
  >();

  now(): number {
    return this.currentMs;
  }

  get pendingTimers(): number {
    return this.timers.size;
  }

  setTimeout(callback: () => void, ms: number): number {
    const id = this.nextTimerId++;
    this.timers.set(id, { fireAtMs: this.currentMs + ms, callback });
    return id;
  }

  clearTimeout(handle: unknown): void {
    if (typeof handle === "number") {
      this.timers.delete(handle);
    }
  }

  advance(ms: number): void {
    const targetMs = this.currentMs + ms;
    while (true) {
      let earliestId: number | null = null;
      let earliestAt = Number.POSITIVE_INFINITY;
      for (const [id, entry] of this.timers) {
        if (entry.fireAtMs <= targetMs && entry.fireAtMs < earliestAt) {
          earliestId = id;
          earliestAt = entry.fireAtMs;
        }
      }
      if (earliestId === null) {
        break;
      }
      const entry = this.timers.get(earliestId)!;
      this.timers.delete(earliestId);
      this.currentMs = Math.max(this.currentMs, entry.fireAtMs);
      entry.callback();
    }
    this.currentMs = targetMs;
  }
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

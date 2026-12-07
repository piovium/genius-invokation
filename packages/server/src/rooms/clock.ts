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

import type { RpcMethod } from "@gi-tcg/typings";
import type { RoomConfig } from "./types";

export interface TurnBudget {
  readonly timeout: number;
  readonly totalTimeout: number;
  finish(remained: number): void;
}

export class TurnClock {
  private config: RoomConfig | null = null;
  private roundTimeout = Number.POSITIVE_INFINITY;
  private initialRoundTimeout = Number.POSITIVE_INFINITY;
  private mutationExtraTimeout = 0;

  configure(config: RoomConfig) {
    this.config = config;
    this.initialRoundTimeout = this.roundTimeout = config.initTotalActionTime;
  }

  resetRound() {
    this.initialRoundTimeout = this.roundTimeout =
      this.config?.roundTotalActionTime ?? Number.POSITIVE_INFINITY;
  }

  addMutationBonus(mutationCount: number) {
    this.mutationExtraTimeout += 0.5 * mutationCount;
  }

  beginTurn(method: RpcMethod | undefined): TurnBudget {
    let totalTimeout = this.initialRoundTimeout;
    const roundTimeout = this.roundTimeout;
    let timeout = Math.ceil(this.mutationExtraTimeout);

    if (method === "rerollDice") {
      const actionTimeout = this.config?.rerollTime ?? Number.POSITIVE_INFINITY;
      timeout += actionTimeout;
      totalTimeout += actionTimeout;
      return {
        timeout,
        totalTimeout,
        finish: () => {
          this.mutationExtraTimeout = 0;
        },
      };
    }

    const actionTimeout = this.config?.actionTime ?? Number.POSITIVE_INFINITY;
    timeout += roundTimeout + actionTimeout;
    totalTimeout += actionTimeout;
    return {
      timeout,
      totalTimeout,
      finish: (remained: number) => {
        this.roundTimeout = Math.min(roundTimeout, remained + 1);
        this.mutationExtraTimeout = 0;
      },
    };
  }
}

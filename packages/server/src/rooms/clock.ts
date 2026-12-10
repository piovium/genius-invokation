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
import type { RoomConfig } from "./types.ts";

export interface TurnBudget {
  readonly timeoutSeconds: number;
  readonly totalSeconds: number;
  finish(remainingSeconds: number): void;
  timeout(): void;
}

export class TurnClock {
  private readonly config: RoomConfig;
  private roundTimeout: number;
  private initialRoundTimeout: number;
  private mutationExtraTimeout = 0;
  private roundEpoch = 0;

  constructor(config: RoomConfig) {
    this.config = config;
    this.initialRoundTimeout = this.roundTimeout = config.initTotalActionTime;
  }

  resetRound() {
    this.roundEpoch++;
    this.initialRoundTimeout = this.roundTimeout =
      this.config.roundTotalActionTime;
  }

  addMutationBonus(mutationCount: number) {
    if (mutationCount > 0) {
      this.mutationExtraTimeout += 0.5 * mutationCount;
    }
  }

  beginTurn(method: RpcMethod | undefined): TurnBudget {
    const roundTimeout = this.roundTimeout;
    const extraTimeout = Math.ceil(this.mutationExtraTimeout);
    const epoch = this.roundEpoch;
    let finished = false;

    if (method === "rerollDice") {
      const actionTimeout = this.config.rerollTime;
      const clearMutationExtra = () => {
        if (finished || epoch !== this.roundEpoch) {
          return;
        }
        finished = true;
        this.mutationExtraTimeout = 0;
      };
      return {
        timeoutSeconds: extraTimeout + actionTimeout,
        totalSeconds: this.initialRoundTimeout + actionTimeout,
        finish: clearMutationExtra,
        timeout: clearMutationExtra,
      };
    }

    const actionTimeout = this.config.actionTime;
    return {
      timeoutSeconds: extraTimeout + roundTimeout + actionTimeout,
      totalSeconds: this.initialRoundTimeout + actionTimeout,
      finish: (remainingSeconds: number) => {
        if (finished || epoch !== this.roundEpoch) {
          return;
        }
        finished = true;
        // Clamp to 0 so responses arriving inside RPC grace never make roundTimeout negative.
        this.roundTimeout = Math.max(
          0,
          Math.min(roundTimeout, remainingSeconds + 1),
        );
        this.mutationExtraTimeout = 0;
      },
      timeout: () => {
        if (finished || epoch !== this.roundEpoch) {
          return;
        }
        finished = true;
        this.roundTimeout = 0;
        this.mutationExtraTimeout = 0;
      },
    };
  }
}

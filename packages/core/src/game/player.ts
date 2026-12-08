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

import { PbPlayerStatus } from "@gi-tcg/typings";
import type { PlayerIO } from "../io";

export interface PlayerConfig {
  alwaysOmni: boolean;
  allowTuningAnyDice: boolean;
}

const DEFAULT_PLAYER_IO: PlayerIO = {
  notify: () => {},
  rpc: async () => {
    throw new Error("Not implemented");
  }
}
const DEFAULT_PLAYER_CONFIG: PlayerConfig = {
  alwaysOmni: false,
  allowTuningAnyDice: false,
}

export class Player {
  public io: PlayerIO = { ...DEFAULT_PLAYER_IO };
  public config: PlayerConfig = { ...DEFAULT_PLAYER_CONFIG };
  constructor() {
    Object.seal(this);
  }
  private _status: PbPlayerStatus = PbPlayerStatus.UNSPECIFIED;
  get status() {
    return this._status;
  }
}

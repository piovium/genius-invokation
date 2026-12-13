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

import console from "node:console";
import { setAsyncContext } from "@gi-tcg/core";
import { createAuth, type Auth } from "./auth.ts";
import type { ServerConfig } from "./config.ts";
import { createDatabase, type Database } from "./db/client.ts";
import { ASSETS_MANAGER } from "./decks/verification.ts";
import { recordGame } from "./games.ts";
import {
  createDeployCoordinator,
  type DeployCoordinator,
} from "./infra/deploy_coordinator.ts";
import { createGameArchive } from "./infra/game_archive.ts";
import { MetricsRegistry } from "./metrics.ts";
import { ProfileRegistry } from "./profiles/registry.ts";
import { RoomManager } from "./rooms/manager.ts";
import { Room } from "./rooms/room.ts";

export interface ServerRuntime extends AsyncDisposable {
  readonly config: ServerConfig;
  readonly db: Database;
  readonly deploy: DeployCoordinator;
  readonly profiles: ProfileRegistry;
  readonly metrics: MetricsRegistry;
  readonly auth: Auth;
  readonly rooms: RoomManager;
}

export async function createRuntime(
  config: ServerConfig,
): Promise<ServerRuntime> {
  await using disposeStack = new AsyncDisposableStack();

  await setAsyncContext(true);
  await ASSETS_MANAGER.prepareForSync();

  const profiles = await ProfileRegistry.load();
  const database = disposeStack.use(await createDatabase(config));
  const deploy = disposeStack.use(
    createDeployCoordinator(config.redisUrl, config.healthzHost),
  );
  const archive = createGameArchive(config);
  const metrics = new MetricsRegistry();
  const auth = createAuth(config);

  const rooms = new RoomManager(profiles, {
    isDeploying: () => deploy.isDeploying(),
    onRoomCreated: () => metrics.incrementCreatedRooms(),
    onRoomStarted: async (room) => {
      await deploy.markRoomActive(room.id, room.config);
      metrics.incrementStartedRooms();
    },
    onRoomFinished: (room, game) => {
      metrics.incrementFinishedRooms();
      const players = room.getPlayers();
      const gameData = JSON.stringify(room.getStateLog());
      archive.uploadGameLog(room.id, gameData);
      if (players.some((player) => player.playerInfo.isGuest)) {
        return;
      }
      const playerIds = players.map(
        (player) => player.playerInfo.id,
      ) as number[];
      const winnerId =
        game.state.winner === null ? null : playerIds[game.state.winner]!;
      void recordGame(database.db, {
        coreVersion: Room.CORE_VERSION,
        gameVersion: room.compiledProfile.profile.id,
        profile: room.compiledProfile.profile,
        data: gameData,
        winnerId,
        playerIds,
      })
        .then(() => metrics.incrementStoredGames())
        .catch((error) => {
          console.error(`Failed to store room ${room.id} game: ${error}`);
        });
    },
    onRoomRemoved: (room) => deploy.markRoomInactive(room.id),
    onGameError: (payload) => archive.sendDebugLog("gameErrorLog", payload),
  });
  metrics.setRoomMetricsProvider(() => rooms.getMetricsSnapshot());

  const ownedStack = disposeStack.move();
  return {
    config,
    db: database.db,
    deploy,
    profiles,
    metrics,
    auth,
    rooms,
    [Symbol.asyncDispose]: () => ownedStack.disposeAsync(),
  };
}

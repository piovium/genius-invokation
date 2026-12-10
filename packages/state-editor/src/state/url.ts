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

import {
  CURRENT_VERSION,
  PlungingStatus,
  StateSymbol,
  VERSIONS,
  getVersionBehavior,
  mergeGameConfigWithDefault,
  serializeGameStateLog,
  type AnyState,
  type AttachmentState,
  type CharacterState,
  type CharacterVariables,
  type EntityDefinition,
  type EntityState,
  type GameConfig,
  type GameData,
  type GameState,
  type PhaseType,
  type PlayerState,
  type Variables,
  type Version,
  type VersionBehavior,
} from "@gi-tcg/core";
import getData from "@gi-tcg/data";
import { DiceType } from "@gi-tcg/typings";
import {
  createAttachmentState,
  createCharacterState,
  createEntityState,
} from "./factory";
import { isRecord } from "./schema";
import { parseStateSnapshot, type SnapshotParseResult } from "./snapshot";

export const DEFAULT_URL_STATE_PARAM = "state";

const V1_PREFIX = "v1.";
const V0_PREFIX = "v0.";
const MAX_TOKEN_CHARS = 128_000;
const MAX_DECOMPRESSED_BYTES = 1_048_576;

const VALID_PHASES = new Set<PhaseType>([
  "initActives",
  "initHands",
  "roll",
  "action",
  "end",
  "gameEnd",
]);

type VariableDiff = Record<string, number | null>;

type CompactAttachmentV1 =
  | readonly [number, number]
  | readonly [number, number, VariableDiff];

type CompactEntityV1 =
  | readonly [number, number]
  | readonly [number, number, VariableDiff]
  | readonly [number, number, VariableDiff | null, readonly CompactAttachmentV1[]];

type CompactCharacterV1 =
  | readonly [number, number]
  | readonly [number, number, VariableDiff]
  | readonly [number, number, VariableDiff | null, readonly CompactEntityV1[]];

type CompactRemovedV1 =
  | readonly ["c", CompactCharacterV1]
  | readonly ["e", CompactEntityV1]
  | readonly ["a", CompactAttachmentV1];

interface CompactPlayerV1 {
  readonly ac: number;
  readonly c: readonly (CompactCharacterV1 | null)[];
  readonly h?: readonly CompactEntityV1[];
  readonly pi?: readonly CompactEntityV1[];
  readonly cs?: readonly CompactEntityV1[];
  readonly sp?: readonly CompactEntityV1[];
  readonly sm?: readonly CompactEntityV1[];
  readonly ip?: readonly number[];
  readonly d?: readonly number[];
  readonly f?: number;
  readonly ps?: number;
  readonly rl?: readonly (readonly [number, readonly number[]])[];
  readonly rm?: readonly CompactRemovedV1[];
}

interface CompactStateV1 {
  readonly gv: string;
  readonly p: PhaseType;
  readonly pp?: PhaseType;
  readonly r: number;
  readonly t: 0 | 1;
  readonly w?: 0 | 1;
  readonly sd: number;
  readonly it: readonly [number, number];
  readonly cfg?: Partial<Omit<GameConfig, "randomSeed">>;
  readonly vb?: Partial<VersionBehavior>;
  readonly pl: readonly [CompactPlayerV1, CompactPlayerV1];
  readonly ex?: readonly (readonly [number, unknown])[];
}

function toBase64Url(bytes: Uint8Array): string {
  const chunkSize = 8192;
  const chunkCount = Math.ceil(bytes.length / chunkSize);
  const binary = Array.from({ length: chunkCount }, (_, index) => {
    const start = index * chunkSize;
    return String.fromCharCode(...bytes.subarray(start, start + chunkSize));
  }).join("");
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function fromBase64Url(encoded: string): Uint8Array {
  if (!/^[A-Za-z0-9\-_]+$/.test(encoded)) {
    throw new Error("Invalid base64url characters in state token.");
  }
  const padded = encoded
    .replaceAll("-", "+")
    .replaceAll("_", "/")
    .padEnd(Math.ceil(encoded.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}

async function deflateRawCompress(text: string): Promise<Uint8Array> {
  const encoded = new TextEncoder().encode(text);
  const compressedStream = new Blob([encoded])
    .stream()
    .pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(compressedStream).arrayBuffer());
}

async function deflateRawDecompress(bytes: Uint8Array): Promise<string> {
  const decompressedStream = new Blob([new Uint8Array(bytes)])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = decompressedStream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > MAX_DECOMPRESSED_BYTES) {
        await reader.cancel();
        throw new Error("Compressed state exceeds safety limit.");
      }
      chunks.push(value);
    }
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  chunks.forEach((chunk) => {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  });
  return new TextDecoder().decode(combined);
}

function normalizeGameVersion(raw: string): string {
  return raw.replace(/^official\//, "");
}

function resolveVersionData(
  rawVersion: string | undefined,
  fallbackData: GameData,
): {
  readonly version: string | undefined;
  readonly supportedVersion: Version | undefined;
  readonly versionWarning: string | undefined;
  readonly data: GameData;
} {
  const normalized = rawVersion ? normalizeGameVersion(rawVersion) : undefined;
  const supported =
    typeof normalized === "string" &&
    (VERSIONS as readonly string[]).includes(normalized)
      ? (normalized as Version)
      : undefined;
  return {
    version: normalized,
    supportedVersion: supported,
    versionWarning: normalized && !supported ? normalized : undefined,
    data: supported ? getData(supported) : fallbackData,
  };
}

function isPlainJsonValue(value: unknown): boolean {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return true;
  }
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.every(isPlainJsonValue);
  }
  if (typeof value === "object") {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return false;
    }
    return Object.values(value).every(
      (entry) => typeof entry !== "undefined" && isPlainJsonValue(entry),
    );
  }
  return false;
}

function requiresV0Fallback(state: GameState): boolean {
  const hasPhaseLogs = state.players.some(
    (player) =>
      player.phaseDamageLog.length > 0 || player.phaseReactionLog.length > 0,
  );
  if (hasPhaseLogs) {
    return true;
  }
  return state.extensions.some((ext) => !isPlainJsonValue(ext.state));
}

function diffVariables(
  actual: Variables,
  defaults: Variables,
): VariableDiff | undefined {
  const diff: VariableDiff = {};
  Object.entries(actual).forEach(([key, value]) => {
    if (typeof value === "number" && !Object.is(defaults[key], value)) {
      diff[key] = value;
    }
  });
  Object.keys(defaults).forEach((key) => {
    if (typeof actual[key] !== "number") {
      diff[key] = null;
    }
  });
  return Object.keys(diff).length > 0 ? diff : undefined;
}

function applyVariableDiff<T extends Variables>(
  base: T,
  rawDiff: unknown,
): T {
  if (typeof rawDiff === "undefined" || rawDiff === null) {
    return base;
  }
  if (!isRecord(rawDiff)) {
    throw new Error("Invalid variable diff record.");
  }
  const next: Record<string, number | undefined> = { ...base };
  Object.entries(rawDiff).forEach(([key, val]) => {
    if (val === null) {
      delete next[key];
    } else if (typeof val === "number" && Number.isFinite(val)) {
      next[key] = val;
    } else {
      throw new Error(`Invalid variable diff value for ${key}.`);
    }
  });
  return next as T;
}

function encodeAttachmentV1(attachment: AttachmentState): CompactAttachmentV1 {
  const defaults = createAttachmentState(
    attachment.definition,
    attachment.id,
  ).variables;
  const diff = diffVariables(attachment.variables, defaults);
  return diff
    ? [attachment.id, attachment.definition.id, diff]
    : [attachment.id, attachment.definition.id];
}

function encodeEntityV1(entity: EntityState): CompactEntityV1 {
  const defaults = createEntityState(entity.definition, entity.id).variables;
  const diff = diffVariables(entity.variables, defaults);
  if (entity.attachments.length > 0) {
    return [
      entity.id,
      entity.definition.id,
      diff ?? null,
      entity.attachments.map(encodeAttachmentV1),
    ];
  }
  return diff
    ? [entity.id, entity.definition.id, diff]
    : [entity.id, entity.definition.id];
}

function encodeCharacterV1(character: CharacterState): CompactCharacterV1 {
  const defaults = createCharacterState(
    character.definition,
    character.id,
  ).variables;
  const diff = diffVariables(character.variables, defaults);
  if (character.entities.length > 0) {
    return [
      character.id,
      character.definition.id,
      diff ?? null,
      character.entities.map(encodeEntityV1),
    ];
  }
  return diff
    ? [character.id, character.definition.id, diff]
    : [character.id, character.definition.id];
}

function encodeRemovedV1(item: AnyState): CompactRemovedV1 {
  if (item[StateSymbol] === "character") {
    return ["c", encodeCharacterV1(item)];
  }
  if (item[StateSymbol] === "entity") {
    return ["e", encodeEntityV1(item)];
  }
  return ["a", encodeAttachmentV1(item)];
}

function encodePlayerFlags(player: PlayerState): number {
  return (
    (player.declaredEnd ? 1 : 0) |
    (player.hasDefeated ? 2 : 0) |
    (player.canCharged ? 4 : 0) |
    (player.legendUsed ? 8 : 0) |
    (player.skipNextTurn ? 16 : 0) |
    (player.defeatedSwitching ? 32 : 0)
  );
}

function encodePlayerV1(player: PlayerState): CompactPlayerV1 {
  const flags = encodePlayerFlags(player);
  const roundSkillEntries = Array.from(
    player.roundSkillLog.entries(),
    ([charId, skills]): readonly [number, readonly number[]] => [
      charId,
      [...skills],
    ],
  );
  return {
    ac: player.activeCharacterId,
    c: player.characters.map((ch) => (ch ? encodeCharacterV1(ch) : null)),
    ...(player.hands.length > 0
      ? { h: player.hands.map(encodeEntityV1) }
      : {}),
    ...(player.pile.length > 0
      ? { pi: player.pile.map(encodeEntityV1) }
      : {}),
    ...(player.combatStatuses.length > 0
      ? { cs: player.combatStatuses.map(encodeEntityV1) }
      : {}),
    ...(player.supports.length > 0
      ? { sp: player.supports.map(encodeEntityV1) }
      : {}),
    ...(player.summons.length > 0
      ? { sm: player.summons.map(encodeEntityV1) }
      : {}),
    ...(player.initialPile.length > 0
      ? { ip: player.initialPile.map((def) => def.id) }
      : {}),
    ...(player.dice.length > 0 ? { d: [...player.dice] } : {}),
    ...(flags !== 0 ? { f: flags } : {}),
    ...(player.plungingStatus !== PlungingStatus.NONE
      ? { ps: player.plungingStatus }
      : {}),
    ...(roundSkillEntries.length > 0 ? { rl: roundSkillEntries } : {}),
    ...(player.removedEntities.length > 0
      ? { rm: player.removedEntities.map(encodeRemovedV1) }
      : {}),
  };
}

function pickConfigDiff(
  config: GameConfig,
): Partial<Omit<GameConfig, "randomSeed">> | undefined {
  const defaults = mergeGameConfigWithDefault({ randomSeed: 0 });
  const entries = (
    Object.keys(defaults) as readonly (keyof GameConfig)[]
  ).filter((key) => key !== "randomSeed" && config[key] !== defaults[key]);
  if (entries.length === 0) {
    return undefined;
  }
  return Object.fromEntries(entries.map((key) => [key, config[key]])) as Partial<
    Omit<GameConfig, "randomSeed">
  >;
}

function pickVersionBehaviorDiff(
  actual: VersionBehavior,
  baseVersion: Version,
): Partial<VersionBehavior> | undefined {
  const defaults = getVersionBehavior(baseVersion);
  const entries = (
    Object.keys(defaults) as readonly (keyof VersionBehavior)[]
  ).filter((key) => actual[key] !== defaults[key]);
  if (entries.length === 0) {
    return undefined;
  }
  return Object.fromEntries(
    entries.map((key) => [key, actual[key]]),
  ) as Partial<VersionBehavior>;
}

function encodeCompactV1(state: GameState, version: string): CompactStateV1 {
  const normalizedVersion = normalizeGameVersion(version);
  const baseVersion = (VERSIONS as readonly string[]).includes(normalizedVersion)
    ? (normalizedVersion as Version)
    : CURRENT_VERSION;
  const cfgDiff = pickConfigDiff(state.config);
  const vbDiff = pickVersionBehaviorDiff(state.versionBehavior, baseVersion);

  return {
    gv: normalizedVersion,
    p: state.phase,
    ...(state.prevPhase !== null ? { pp: state.prevPhase } : {}),
    r: state.roundNumber,
    t: state.currentTurn,
    ...(state.winner !== null ? { w: state.winner } : {}),
    sd: state.config.randomSeed,
    it: [state.iterators.random, state.iterators.id],
    ...(cfgDiff ? { cfg: cfgDiff } : {}),
    ...(vbDiff ? { vb: vbDiff } : {}),
    pl: [encodePlayerV1(state.players[0]), encodePlayerV1(state.players[1])],
    ...(state.extensions.length > 0
      ? {
          ex: state.extensions.map(
            (ext): readonly [number, unknown] => [
              ext.definition.id,
              ext.state,
            ],
          ),
        }
      : {}),
  };
}

function requireTuplePair(
  raw: unknown,
  label: string,
): readonly [number, number] {
  if (
    !Array.isArray(raw) ||
    raw.length < 2 ||
    typeof raw[0] !== "number" ||
    typeof raw[1] !== "number"
  ) {
    throw new Error(`Invalid ${label} tuple.`);
  }
  return [raw[0], raw[1]];
}

function decodeAttachmentV1(raw: unknown, data: GameData): AttachmentState {
  const [id, defId] = requireTuplePair(raw, "attachment");
  const definition = data.attachments.get(defId);
  if (!definition) {
    throw new Error(`Unknown attachment definition id ${defId}.`);
  }
  const base = createAttachmentState(definition, id);
  return {
    ...base,
    variables: applyVariableDiff(base.variables, (raw as readonly unknown[])[2]),
  };
}

function decodeEntityV1(raw: unknown, data: GameData): EntityState {
  const [id, defId] = requireTuplePair(raw, "entity");
  const definition = data.entities.get(defId);
  if (!definition) {
    throw new Error(`Unknown entity definition id ${defId}.`);
  }
  const base = createEntityState(definition, id);
  const tuple = raw as readonly unknown[];
  const rawAttachments = tuple[3];
  const attachments =
    typeof rawAttachments === "undefined"
      ? []
      : Array.isArray(rawAttachments)
        ? rawAttachments.map((item) => decodeAttachmentV1(item, data))
        : (() => {
            throw new Error("Invalid entity attachments list.");
          })();
  return {
    ...base,
    variables: applyVariableDiff(base.variables, tuple[2]),
    attachments,
  };
}

function decodeCharacterV1(raw: unknown, data: GameData): CharacterState {
  const [id, defId] = requireTuplePair(raw, "character");
  const definition = data.characters.get(defId);
  if (!definition) {
    throw new Error(`Unknown character definition id ${defId}.`);
  }
  const base = createCharacterState(definition, id);
  const tuple = raw as readonly unknown[];
  const rawEntities = tuple[3];
  const entities =
    typeof rawEntities === "undefined"
      ? []
      : Array.isArray(rawEntities)
        ? rawEntities.map((item) => decodeEntityV1(item, data))
        : (() => {
            throw new Error("Invalid character entities list.");
          })();
  return {
    ...base,
    variables: applyVariableDiff<CharacterVariables>(base.variables, tuple[2]),
    entities,
  };
}

function decodeRemovedV1(raw: unknown, data: GameData): AnyState {
  if (!Array.isArray(raw) || raw.length !== 2) {
    throw new Error("Invalid removed entity entry.");
  }
  const [kind, payload]: readonly unknown[] = raw;
  if (kind === "c") {
    return decodeCharacterV1(payload, data);
  }
  if (kind === "e") {
    return decodeEntityV1(payload, data);
  }
  if (kind === "a") {
    return decodeAttachmentV1(payload, data);
  }
  throw new Error("Unknown removed entity tag.");
}

function decodeEntityArrayV1(
  raw: unknown,
  data: GameData,
  label: string,
): EntityState[] {
  if (typeof raw === "undefined") {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new Error(`Invalid ${label} list.`);
  }
  return raw.map((item) => decodeEntityV1(item, data));
}

function decodePlayerV1(
  who: 0 | 1,
  raw: unknown,
  data: GameData,
): PlayerState {
  if (!isRecord(raw) || typeof raw.ac !== "number" || !Array.isArray(raw.c)) {
    throw new Error(`Invalid player ${who} payload.`);
  }
  const flags = typeof raw.f === "number" ? raw.f : 0;
  const initialPile: EntityDefinition[] =
    typeof raw.ip === "undefined"
      ? []
      : Array.isArray(raw.ip)
        ? raw.ip.map((id) => {
            if (typeof id !== "number") {
              throw new Error("Invalid initialPile entry.");
            }
            const def = data.entities.get(id);
            if (!def) {
              throw new Error(`Unknown initialPile entity id ${id}.`);
            }
            return def;
          })
        : (() => {
            throw new Error("Invalid initialPile list.");
          })();

  const dice: DiceType[] =
    typeof raw.d === "undefined"
      ? []
      : Array.isArray(raw.d) && raw.d.every((d) => typeof d === "number")
        ? (raw.d as DiceType[])
        : (() => {
            throw new Error("Invalid dice list.");
          })();

  const roundSkillEntries: readonly (readonly [number, number[]])[] =
    typeof raw.rl === "undefined"
      ? []
      : Array.isArray(raw.rl)
        ? raw.rl.map((entry) => {
            if (
              !Array.isArray(entry) ||
              entry.length !== 2 ||
              typeof entry[0] !== "number" ||
              !Array.isArray(entry[1]) ||
              !entry[1].every((id) => typeof id === "number")
            ) {
              throw new Error("Invalid roundSkillLog entry.");
            }
            return [entry[0], [...entry[1]]] as const;
          })
        : (() => {
            throw new Error("Invalid roundSkillLog payload.");
          })();

  const removedEntities: AnyState[] =
    typeof raw.rm === "undefined"
      ? []
      : Array.isArray(raw.rm)
        ? raw.rm.map((item) => decodeRemovedV1(item, data))
        : (() => {
            throw new Error("Invalid removedEntities payload.");
          })();

  return {
    [StateSymbol]: "player",
    who,
    activeCharacterId: raw.ac,
    characters: raw.c.map((item) =>
      item === null
        ? (null as unknown as CharacterState)
        : decodeCharacterV1(item, data),
    ),
    hands: decodeEntityArrayV1(raw.h, data, "hands"),
    pile: decodeEntityArrayV1(raw.pi, data, "pile"),
    combatStatuses: decodeEntityArrayV1(raw.cs, data, "combatStatuses"),
    supports: decodeEntityArrayV1(raw.sp, data, "supports"),
    summons: decodeEntityArrayV1(raw.sm, data, "summons"),
    initialPile,
    dice,
    declaredEnd: Boolean(flags & 1),
    hasDefeated: Boolean(flags & 2),
    canCharged: Boolean(flags & 4),
    legendUsed: Boolean(flags & 8),
    skipNextTurn: Boolean(flags & 16),
    defeatedSwitching: Boolean(flags & 32),
    plungingStatus:
      typeof raw.ps === "number"
        ? (raw.ps as PlungingStatus)
        : PlungingStatus.NONE,
    roundSkillLog: new Map(roundSkillEntries),
    phaseDamageLog: [],
    phaseReactionLog: [],
    removedEntities,
  };
}

function decodeCompactV1(
  raw: unknown,
  fallbackData: GameData,
): SnapshotParseResult {
  if (
    !isRecord(raw) ||
    typeof raw.gv !== "string" ||
    typeof raw.p !== "string" ||
    !VALID_PHASES.has(raw.p as PhaseType) ||
    typeof raw.r !== "number" ||
    (raw.t !== 0 && raw.t !== 1) ||
    typeof raw.sd !== "number" ||
    !Array.isArray(raw.it) ||
    raw.it.length !== 2 ||
    typeof raw.it[0] !== "number" ||
    typeof raw.it[1] !== "number" ||
    !Array.isArray(raw.pl) ||
    raw.pl.length !== 2
  ) {
    return { ok: false, error: "Invalid compact game state token." };
  }

  const prevPhase =
    typeof raw.pp === "string" && VALID_PHASES.has(raw.pp as PhaseType)
      ? (raw.pp as PhaseType)
      : null;
  const winner = raw.w === 0 || raw.w === 1 ? raw.w : null;

  const { version, supportedVersion, versionWarning, data } =
    resolveVersionData(raw.gv, fallbackData);

  const defaultConfig = mergeGameConfigWithDefault({ randomSeed: 0 });
  const config: GameConfig = {
    ...defaultConfig,
    ...(isRecord(raw.cfg) ? (raw.cfg as Partial<GameConfig>) : {}),
    randomSeed: raw.sd,
  };
  const versionBehavior: VersionBehavior = {
    ...getVersionBehavior(supportedVersion ?? CURRENT_VERSION),
    ...(isRecord(raw.vb) ? (raw.vb as Partial<VersionBehavior>) : {}),
  };

  try {
    const players: [PlayerState, PlayerState] = [
      decodePlayerV1(0, raw.pl[0], data),
      decodePlayerV1(1, raw.pl[1], data),
    ];

    const extensions =
      typeof raw.ex === "undefined"
        ? []
        : Array.isArray(raw.ex)
          ? raw.ex.map((entry) => {
              if (!Array.isArray(entry) || entry.length !== 2) {
                throw new Error("Invalid extension entry.");
              }
              const [extId, extState]: readonly unknown[] = entry;
              if (typeof extId !== "number") {
                throw new Error("Invalid extension id.");
              }
              const definition = data.extensions.get(extId);
              if (!definition) {
                throw new Error(`Unknown extension id ${extId}.`);
              }
              return {
                [StateSymbol]: "extension" as const,
                definition,
                state: extState,
              };
            })
          : (() => {
              throw new Error("Invalid extensions payload.");
            })();

    const value: GameState = {
      [StateSymbol]: "game",
      data,
      config,
      versionBehavior,
      iterators: {
        random: raw.it[0],
        id: raw.it[1],
      },
      phase: raw.p as PhaseType,
      prevPhase,
      roundNumber: raw.r,
      currentTurn: raw.t,
      winner,
      players,
      extensions,
    };

    return {
      ok: true,
      value,
      ...(version ? { version } : {}),
      ...(versionWarning ? { versionWarning } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Encode a {@link GameState} into a URL-safe compressed token (`v1.<b64>` or `v0.<b64>`). */
export async function encodeStateUrlToken(
  state: GameState,
  version: string = CURRENT_VERSION,
): Promise<string> {
  if (requiresV0Fallback(state)) {
    const payload = JSON.stringify({
      gv: version,
      ...serializeGameStateLog([{ state, canResume: true }]),
    });
    const compressed = await deflateRawCompress(payload);
    return `${V0_PREFIX}${toBase64Url(compressed)}`;
  }

  const compactJson = JSON.stringify(encodeCompactV1(state, version));
  const compressed = await deflateRawCompress(compactJson);
  return `${V1_PREFIX}${toBase64Url(compressed)}`;
}

/** Decode a URL-safe state token (`v1.<b64>` or `v0.<b64>`) back into a {@link GameState}. */
export async function decodeStateUrlToken(
  token: string,
  fallbackData: GameData,
): Promise<SnapshotParseResult> {
  const trimmed = token.trim();
  if (!trimmed) {
    return { ok: false, error: "Empty state token." };
  }
  if (trimmed.length > MAX_TOKEN_CHARS) {
    return { ok: false, error: "State token exceeds maximum allowed length." };
  }

  try {
    if (trimmed.startsWith(V0_PREFIX)) {
      const text = await deflateRawDecompress(
        fromBase64Url(trimmed.slice(V0_PREFIX.length)),
      );
      return parseStateSnapshot(text, fallbackData);
    }
    if (trimmed.startsWith(V1_PREFIX)) {
      const text = await deflateRawDecompress(
        fromBase64Url(trimmed.slice(V1_PREFIX.length)),
      );
      return decodeCompactV1(JSON.parse(text) as unknown, fallbackData);
    }
    return { ok: false, error: "Unsupported state token prefix." };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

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

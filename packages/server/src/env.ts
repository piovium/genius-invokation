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

export interface S3Config {
  readonly endpoint: string;
  readonly region: string | undefined;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly prefix: string | undefined;
}

export interface RailwayMetadata {
  readonly serviceName: string;
  readonly publicDomain: string;
  readonly commitMessage: string;
  readonly commitSha: string;
  readonly author: string;
  readonly branch: string;
}

export interface GitHubOAuthConfig {
  readonly clientId: string | undefined;
  readonly clientSecret: string | undefined;
  readonly codeExchangeUrl: string;
  readonly getUserApiUrl: string;
}

export interface ServerEnv {
  readonly isProduction: boolean;
  readonly port: number;
  readonly jwtSecret: string;
  readonly databaseUrl: string | null;
  readonly databaseConnectionLimit: number | undefined;
  readonly pgliteDataDir: string | undefined;
  readonly redisUrl: string | null;
  readonly healthzHost: string | null;
  readonly debugLogReceiveUrl: string | null;
  readonly github: GitHubOAuthConfig;
  readonly s3: S3Config | null;
  readonly railway: RailwayMetadata | null;
}

function nonEmpty(value: string | undefined): string | null {
  return value && value.length > 0 ? value : null;
}

function requireEnv(
  source: NodeJS.ProcessEnv,
  key: string,
  context?: string,
): string {
  const value = nonEmpty(source[key]);
  if (!value) {
    throw new Error(
      context
        ? `${key} environment variable is required when ${context}.`
        : `${key} environment variable is not set.`,
    );
  }
  return value;
}

function parsePort(raw: string | undefined): number {
  if (!raw) {
    return 3000;
  }
  const port = Number(raw);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid PORT environment variable: ${raw}`);
  }
  return port;
}

function parseConnectionLimit(raw: string | undefined): number | undefined {
  if (!raw) {
    return undefined;
  }
  const limit = Number(raw);
  return Number.isInteger(limit) && limit > 0 ? limit : undefined;
}

function parseS3Config(source: NodeJS.ProcessEnv): S3Config | null {
  const endpoint = nonEmpty(source.S3_ENDPOINT);
  if (!endpoint) {
    return null;
  }
  return Object.freeze({
    endpoint,
    region: source.S3_REGION,
    bucket: requireEnv(source, "S3_BUCKET", "S3_ENDPOINT is set"),
    accessKeyId: requireEnv(source, "S3_ACCESS_KEY_ID", "S3_ENDPOINT is set"),
    secretAccessKey: requireEnv(
      source,
      "S3_SECRET_ACCESS_KEY",
      "S3_ENDPOINT is set",
    ),
    prefix: nonEmpty(source.S3_PREFIX) ?? undefined,
  });
}

function parseRailwayMetadata(
  source: NodeJS.ProcessEnv,
): RailwayMetadata | null {
  const serviceName = nonEmpty(source.RAILWAY_SERVICE_NAME);
  if (!serviceName) {
    return null;
  }
  return Object.freeze({
    serviceName,
    publicDomain: source.RAILWAY_PUBLIC_DOMAIN ?? "",
    commitMessage: source.RAILWAY_GIT_COMMIT_MESSAGE ?? "",
    commitSha: source.RAILWAY_GIT_COMMIT_SHA || "unknown",
    author: source.RAILWAY_GIT_AUTHOR || "unknown",
    branch: source.RAILWAY_GIT_BRANCH ?? "",
  });
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
  return Object.freeze({
    isProduction: source.NODE_ENV === "production",
    port: parsePort(source.PORT),
    jwtSecret: requireEnv(source, "JWT_SECRET"),
    databaseUrl: nonEmpty(source.DATABASE_URL),
    databaseConnectionLimit: parseConnectionLimit(
      source.DATABASE_CONNECTION_LIMIT,
    ),
    pgliteDataDir: nonEmpty(source.PGLITE_DATA_DIR) ?? undefined,
    redisUrl: nonEmpty(source.REDIS_URL),
    healthzHost: nonEmpty(source.HEALTHZ_HOST),
    debugLogReceiveUrl: nonEmpty(source.DEBUG_LOG_RECEIVE_URL),
    github: Object.freeze({
      clientId: nonEmpty(source.GH_CLIENT_ID) ?? undefined,
      clientSecret: nonEmpty(source.GH_CLIENT_SECRET) ?? undefined,
      codeExchangeUrl:
        nonEmpty(source.GH_CODE_EXCHANGE_URL) ??
        "https://github.com/login/oauth/access_token",
      getUserApiUrl:
        nonEmpty(source.GH_GET_USER_API_URL) ?? "https://api.github.com/user",
    }),
    s3: parseS3Config(source),
    railway: parseRailwayMetadata(source),
  });
}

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

import { readFile } from "node:fs/promises";
import { extname, isAbsolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createJiti } from "jiti";
import { parse as parseYaml } from "yaml";
import JSON5 from "json5";
import { parse as parseToml } from "smol-toml";

export interface LoadedReference<T = unknown> {
  value: T;
  source: URL;
}
const isRemote = (url: URL) =>
  url.protocol === "https:" || url.protocol === "http:";

const hasProtocol = (reference: string) =>
  /^[a-z][a-z\d+.-]*:/i.test(reference);

const isRelativePath = (reference: string) => /^\.{1,2}[\\/]/.test(reference);

function resolveUrl(reference: string, parent: URL): URL {
  if (isRemote(parent)) {
    if (reference.startsWith("/")) {
      return new URL(reference, parent);
    }
    if (isAbsolute(reference)) {
      throw new Error("Remote configuration cannot reference local files");
    }
    if (hasProtocol(reference)) {
      return new URL(reference);
    }
    if (isRelativePath(reference)) {
      return new URL(reference.replaceAll("\\", "/"), parent);
    }
    throw new Error("Remote configuration cannot resolve local packages");
  }
  if (isAbsolute(reference)) {
    return pathToFileURL(reference);
  }
  if (hasProtocol(reference)) {
    return new URL(reference);
  }
  if (isRelativePath(reference)) {
    return new URL(reference.replaceAll("\\", "/"), parent);
  }
  return new URL(
    createJiti(parent.href, { fsCache: false }).esmResolve(reference),
  );
}

export function resolveReference(reference: string, parent: URL): URL {
  const url = resolveUrl(reference, parent);
  if (url.protocol === "file:") {
    if (isRemote(parent)) {
      throw new Error(
        `Unsupported remote configuration protocol: ${url.protocol}`,
      );
    }
    return pathToFileURL(fileURLToPath(url));
  }
  if (!isRemote(url)) {
    throw new Error(
      isRemote(parent)
        ? `Unsupported remote configuration protocol: ${url.protocol}`
        : `Unsupported configuration protocol: ${url.protocol}`,
    );
  }
  return url;
}

function parseConfigText(extension: string, text: string, source: URL): unknown {
  switch (extension) {
    case ".json":
    case ".jsonc":
    case ".json5":
      return JSON5.parse(text);
    case ".yaml":
    case ".yml":
      return parseYaml(text);
    case ".toml":
      return parseToml(text);
    case ".gts":
      return { fileUri: source.href, content: text };
    default:
      throw new Error(`Unsupported configuration format: ${source}`);
  }
}

const isExecutableExtension = (ext: string) => /^\.[cm]?[jt]s$/.test(ext);

async function loadExternalReference(
  reference: string,
  parent: URL,
  context?: unknown,
): Promise<LoadedReference> {
  const source = resolveReference(reference, parent);
  const extension = extname(source.pathname).toLowerCase();
  if (isExecutableExtension(extension)) {
    if (isRemote(source)) {
      throw new Error("Remote executable configuration is not supported");
    }
    // Disable fsCache so executable configs still load inside read-only Distroless containers.
    const jiti = createJiti(parent.href, { fsCache: false });
    const imported = await jiti.import(fileURLToPath(source), {
      default: true,
    });
    return {
      value: typeof imported === "function" ? await imported(context) : imported,
      source,
    };
  }
  if (isRemote(source)) {
    const response = await fetch(source, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      throw new Error(`Cannot load ${source}: HTTP ${response.status}`);
    }
    const finalSource = new URL(response.url);
    const finalExtension = extname(finalSource.pathname).toLowerCase();
    if (isExecutableExtension(finalExtension)) {
      throw new Error("Remote executable configuration is not supported");
    }
    return {
      value: parseConfigText(finalExtension, await response.text(), finalSource),
      source: finalSource,
    };
  }
  return {
    value: parseConfigText(extension, await readFile(source, "utf8"), source),
    source,
  };
}

export interface ReferenceSchema<T> {
  assert(data: unknown): T;
}

export async function loadReference<T>(
  entry: unknown,
  parent: URL,
  schema: ReferenceSchema<T>,
  inlineSchema: ReferenceSchema<T> = schema,
  context?: unknown,
): Promise<LoadedReference<T>> {
  if (typeof entry === "string") {
    const { value, source } = await loadExternalReference(
      entry,
      parent,
      context,
    );
    return {
      value: schema.assert(value),
      source,
    };
  } else {
    return {
      value: inlineSchema.assert(entry),
      source: parent,
    };
  }
}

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

interface LoadedReference<T = unknown> {
  value: T;
  source: URL;
}

const jiti = createJiti(import.meta.url);

const TEXT_PARSERS: Record<string, (text: string) => unknown> = {
  ".json": (text) => JSON5.parse(text),
  ".jsonc": (text) => JSON5.parse(text),
  ".json5": (text) => JSON5.parse(text),
  ".yaml": (text) => parseYaml(text),
  ".yml": (text) => parseYaml(text),
  ".toml": (text) => parseToml(text),
};

const isRemote = (url: URL) =>
  url.protocol === "https:" || url.protocol === "http:";

const hasProtocol = (reference: string) =>
  /^[a-z][a-z\d+.-]*:/i.test(reference);

const isRelativePath = (reference: string) => /^\.{1,2}[\\/]/.test(reference);

function resolveReference(reference: string, parent: URL): URL {
  if (isRemote(parent)) {
    return resolveRemoteReference(reference, parent);
  }
  const url = isAbsolute(reference)
    ? pathToFileURL(reference)
    : hasProtocol(reference)
      ? new URL(reference)
      : isRelativePath(reference)
        ? new URL(reference.replaceAll("\\", "/"), parent)
        : // package name
          new URL(import.meta.resolve(reference, parent.href));
  if (url.protocol === "file:") {
    // normalize
    return pathToFileURL(fileURLToPath(url));
  }
  if (!isRemote(url)) {
    throw new Error(`Unsupported configuration protocol: ${url.protocol}`);
  }
  return url;
}

function parseRemoteReferenceUrl(reference: string, parent: URL): URL {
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

function resolveRemoteReference(reference: string, parent: URL): URL {
  const url = parseRemoteReferenceUrl(reference, parent);
  if (!isRemote(url)) {
    throw new Error(
      `Unsupported remote configuration protocol: ${url.protocol}`,
    );
  }
  return url;
}

async function readReferenceText(source: URL) {
  if (!isRemote(source)) {
    return { source, text: await readFile(source, "utf8") };
  }
  const response = await fetch(source);
  if (!response.ok) {
    throw new Error(`Cannot load ${source}: HTTP ${response.status}`);
  }
  return { source: new URL(response.url), text: await response.text() };
}

async function loadExternalReference(
  reference: string,
  parent: URL,
  context?: unknown,
): Promise<LoadedReference> {
  const initialSource = resolveReference(reference, parent);
  const extension = extname(initialSource.pathname).toLowerCase();
  if (/^\.[cm]?[jt]s$/.test(extension)) {
    if (isRemote(initialSource)) {
      throw new Error("Remote executable configuration is not supported");
    }
    const imported = await jiti.import(fileURLToPath(initialSource), {
      default: true,
    });
    const value =
      typeof imported === "function" ? await imported(context) : imported;
    return { value, source: initialSource };
  }
  const { source, text } = await readReferenceText(initialSource);
  if (extension === ".gts") {
    return { value: { fileUri: source.href, content: text }, source };
  }
  const parse = TEXT_PARSERS[extension];
  if (!parse) {
    throw new Error(`Unsupported configuration format: ${source}`);
  }
  return { value: parse(text), source };
}

export async function loadReference<T>(
  entry: unknown,
  parent: URL,
  schema: { assert: (data: unknown) => T },
  inlineSchema: { assert: (data: unknown) => T } = schema,
  context?: unknown,
): Promise<LoadedReference<T>> {
  if (typeof entry !== "string") {
    return {
      value: inlineSchema.assert(entry),
      source: parent,
    };
  }
  const { value, source } = await loadExternalReference(entry, parent, context);
  return {
    value: schema.assert(value),
    source,
  };
}

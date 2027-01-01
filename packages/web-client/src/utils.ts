// Copyright (C) 2024-2025 Guyutongxue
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

import type { Deck } from "@gi-tcg/typings";
import type { Translator } from "./i18n";
import axios, { isAxiosError } from "axios";

export async function getAllPages<T>(
  url: string,
  params: Record<string, string>,
  signal?: AbortSignal,
) {
  const items: T[] = [];
  while (true) {
    const { data } = await axios.get<{ data: T[]; count: number }>(url, {
      params: { ...params, skip: items.length || void 0, take: 100 },
      signal,
    });
    items.push(...data.data);
    if (!data.data.length || items.length >= data.count) {
      return items;
    }
  }
}

export function getErrorMessage(error: unknown): string {
  if (isAxiosError<{ error?: { message?: unknown } }>(error)) {
    const errorField = error.response?.data?.error;
    if (errorField) {
      if (typeof errorField === "string") {
        return errorField;
      } else {
        return JSON.stringify(errorField);
      }
    }
  }
  return error instanceof Error ? error.message : String(error);
}

export type PlayerInfo = (
  | { kind: "user"; id: number }
  | { kind: "guest"; id: `guest-${string}`; avatarUrl?: string | null }
  | { kind: "bot"; id: `bot-${string}`; botId: number }
) & {
  name: string;
  deck: Deck;
};

export function getGithubAvatarUrl(userId: number) {
  return `https://avatars.githubusercontent.com/u/${userId}?v=4`;
}

function hashCode(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++)
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}

export const EMPTY_IMAGE = `data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7`;

export function avatarToUrl(avatar: string): string {
  return `${import.meta.env.BASE_URL}avatars/${avatar}`;
}

export function getGuestAvatarUrl(name: string, avatarUrl?: string | null) {
  // Previously saved guest avatars used /avatars/ even on subpath deployments.
  const avatar = avatarUrl?.split("/").at(-1);
  if (avatar && AVATARS.includes(avatar)) {
    return avatarToUrl(avatar);
  }
  return avatarToUrl(AVATARS[Math.abs(hashCode(name)) % AVATARS.length]);
}

export function getPlayerAvatarUrl(player: PlayerInfo): string {
  switch (player.kind) {
    case "user":
      return getGithubAvatarUrl(player.id);
    case "guest":
      return getGuestAvatarUrl(player.name, player.avatarUrl);
    case "bot":
      return `${import.meta.env.BASE_URL}ineffa.png`;
  }
}

export async function copyShareCode(content: string, t: Translator) {
  let textarea: HTMLTextAreaElement | null = null;
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(content);
    } else {
      textarea = document.createElement("textarea");
      textarea.value = content;
      textarea.style.position = "fixed";
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      document.execCommand("copy");
    }
    alert(t("shareCodeCopied", { code: content }));
  } catch (e) {
    alert(
      t("shareCodeFallback", {
        code: content,
        error: (e as Error).message,
      }),
    );
  } finally {
    if (textarea) {
      document.body.removeChild(textarea);
    }
  }
}

export function roomIdToCode(id: number) {
  return String(id).padStart(4, "0");
}

export function roomCodeToId(code: string) {
  return Number.parseInt(code, 10);
}

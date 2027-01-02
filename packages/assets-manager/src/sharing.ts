// Copyright (C) 2025 Guyutongxue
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

import type { Deck } from "@gi-tcg/typings";
import shareIdMap from "./data/share_id.json" with { type: "json" };
/**
 * 标记为“国服”的为经过测试只在国服生效的屏蔽词
 * 标记为“亚服”的为经过测试只在亚服生效的屏蔽词
 * 标记为“might be removed”的为早期收集的屏蔽词，在国服和亚服均未被屏蔽，不排除为其他服务器的屏蔽词
 * 未标记的有早期收集的（不确定生效的服务器），或者在多个服务器生效的
 */
const BLOCK_WORDS: string[] = [
  "1s", // 国服
  "2c8", // 亚服
  "2g1c",
  "4jg", // 亚服
  "4jk", // 亚服
  "5l3", // 亚服
  "64", // 国服，似乎存在正则
  "6four", // 国服
  "6iv", // 国服
  "6si", // 国服
  "89", // might be removed
  "8jiu",
  "92f", // 国服
  "99bb", // 亚服
  "a55", // 亚服
  "anal",
  "anus",
  "ass", // 国服
  "ash0le",
  "b00b", // 亚服
  "b1tch",
  "b17ch",
  "ba9", // 国服
  "bb1", // 亚服
  "bbw", // 国服
  "bdsm",
  "beaner",
  "bi7ch",
  "bimbos",
  "bitch",
  "boob",
  "boner",
  "c0cks",
  "c0n", // 亚服
  "c4", // might be removed
  "cag", // might be removed
  "ccp",
  "chink",
  "clit",
  "cnm", // 国服
  "cnn", // 国服
  "cock",
  "coons",
  "cum", // 国服
  "cunt",
  "cuum", // 亚服
  "cv0", // 国服
  "darkie",
  "dick",
  "dildo",
  "dilld0",
  "dommes",
  "dpp",
  "dvda",
  "ecchi",
  "erotic",
  "f4k", // 亚服
  "fag1t",
  "fagg1t",
  "faggot",
  "fck", // 国服
  "fdp", // 亚服
  "fecal",
  "felch",
  "feltch",
  "femdom",
  "flg", // 国服
  "fm2", // 亚服
  "fuck",
  "gay", // 国服
  "gcd", // 国服
  "gdm", // 亚服
  "ggc", // 亚服
  "girlon",
  "goatcx",
  "goatse",
  "gokkun",
  "grope",
  "guro",
  "gwg", // 国服
  "hentai",
  "hitler",
  "hjt", // 国服
  "honkey",
  "hooker",
  "incest",
  "j8",
  "jba", // 国服
  "ji8", // 国服
  "jiba",
  "jiz", // 亚服 国服jizz
  "juggs",
  "jzm",
  "k7", // 亚服，似乎存在正则
  "kike",
  "kinky",
  "kmt",
  "kock", // 亚服
  "liu4",
  "liusi",
  "lolita",
  "lsp", // 国服
  "m0m", // 亚服
  "m2f", // 国服
  "mh0", // 亚服
  "milf",
  "mof0",
  "nambla",
  "negro",
  "nignog",
  "nigga",
  "nigger",
  "nipple",
  "njink", // 亚服
  "nmd", // 国服
  "ntd", // 国服
  "ntr", // 国服
  "nympho",
  "orgasm",
  "orgy",
  "p0rn",
  "p2np",
  "p3t", // 亚服
  "paki",
  "panty",
  "pcp", // might be removed
  "penis",
  "phuq", // 亚服
  "pig", // 疑似美服
  "poof",
  "poon",
  "porn",
  "pqp", // 亚服
  "prr", // 亚服
  "pthc",
  "pu55i",
  "pu55y",
  "pubes",
  "puki",
  "punany",
  "pussy",
  "queaf",
  "queef",
  "queer",
  "quim",
  "rape",
  "raping",
  "rapist",
  "rbq", // 国服
  "rectum",
  "rimjob",
  "s2x", // 亚服
  "s3x", // 亚服
  "sadism",
  "scat",
  "semen",
  "sex",
  "sh7t", // 亚服
  "shit",
  "shota",
  "six4",
  "skeet",
  "slut",
  "slvt", // 亚服
  "smut",
  "sodomy",
  "spic",
  "spooge",
  "spunk",
  "suck",
  "t3k", // 亚服
  "t41", // 亚服
  "t43", // 亚服
  "t4e", // 亚服
  "t4i", // 亚服
  "tits",
  "tiedup",
  "titty",
  "tmd", // 亚服
  "tosser",
  "tranny",
  "tushy",
  "twat",
  "twink",
  "vagina",
  "vi4", // 国服
  "viiv",
  "vpn",
  "vulva",
  "waf", // 国服
  "wank",
  "whore",
  "wh0re",
  "wtf", // 亚服
  "x3r",
  "xdd", // 国服
  "xjp", // 国服
  "yaoi",
  "yiffy",
];
/**
 * 分享码由 base64 组成，其中包含 `+` 和 `/` 两个符号。
 * 服务器端对屏蔽词的匹配会忽略（跳过）这两个符号，
 * 因此形如 `nt+r`、`n/t/r` 的分享码也会被 `ntr` 拦截。
 * 这里在屏蔽词各字符之间允许插入任意数量的 `+` 或 `/`，以复现该行为。
 */
const BLOCK_WORDS_RE = new RegExp(
  BLOCK_WORDS.map((word) => word.split("").join("[+/]*")).join("|"),
  "i",
);

/** 解析原始分享码为分享码 id 数组 */
export function decodeRaw(src: string) {
  const arr = Array.from(atob(src), (c) => c.codePointAt(0)!);
  if (arr.length !== 51) {
    throw new Error("Invalid input");
  }
  const last = arr.pop()!;
  const reordered = [
    ...Array.from({ length: 25 }, (_, i) => (arr[2 * i]! - last) & 0xff),
    ...Array.from({ length: 25 }, (_, i) => (arr[2 * i + 1]! - last) & 0xff),
    0,
  ];
  const result = Array.from({ length: 17 }).flatMap((_, i) => [
    (reordered[i * 3]! << 4) + (reordered[i * 3 + 1]! >> 4),
    ((reordered[i * 3 + 1]! & 0xf) << 8) + reordered[i * 3 + 2]!,
  ]);
  result.pop();
  return result;
}

/** 将原始分享码 id 数组编码为分享码 */
export function encodeRaw(arr: readonly number[]) {
  if (arr.length !== 33) {
    throw new Error("Invalid input: should be exactly 33 number");
  }
  const padded = [...arr, 0];
  const reordered = Array.from({ length: 17 }).flatMap((_, i) => [
    padded[i * 2]! >> 4,
    ((padded[i * 2]! & 0xf) << 4) + (padded[i * 2 + 1]! >> 8),
    arr[i * 2 + 1]! & 0xff,
  ]);
  for (let last = 0; last < 0xff; last++) {
    const original = Array.from({ length: 25 }).flatMap((_, i) => [
      (reordered[i]! + last) & 0xff,
      (reordered[i + 25]! + last) & 0xff,
    ]);
    const encoded = btoa(String.fromCodePoint(...original, last));
    if (!BLOCK_WORDS_RE.test(encoded)) {
      return encoded;
    }
  }
  throw new Error("Not found");
}

/**
 * 将分享码 id 转换为卡牌定义 id
 * @param shareId 分享码 id
 * @returns 卡牌定义 id
 */
function shareIdToId(shareId: number): number {
  const map = shareIdMap as Record<string, number>;
  const id = map[shareId];
  if (!id) {
    throw new Error(`Invalid share ID ${shareId}`);
  }
  return Number(id);
}

/**
 * 将卡牌定义 id 转换为分享码 id
 * @param id 卡牌定义 id
 * @returns 分享码 id
 */
function idToShareId(id: number): number {
  if (!id) {
    return 0;
  }
  const map = shareIdMap as Record<string, number>;
  const shareId = Object.entries(map).find(([, v]) => v === id);
  if (!shareId) {
    throw new Error(`Invalid ID ${id}`);
  }
  return Number(shareId[0]);
}

/**
 * 将牌组编码为分享码
 * @param deck 牌组（卡牌定义 id）
 * @returns 分享码
 */
export function staticEncode(deck: Deck) {
  const { characters, cards } = deck;
  if (characters.length > 3 || cards.length > 30) {
    throw new Error("Expected at most 3 characters and 30 action cards");
  }
  const raw = Array.from({ length: 33 }, (_, idx) => {
    return idToShareId((idx < 3 ? characters[idx] : cards[idx - 3]) ?? 0);
  });
  return encodeRaw(raw);
}

export interface DecodeOptions {
  requireComplete?: boolean;
}

/**
 * 将分享码解析为牌组
 * @param src 分享码
 * @returns 解析得到的牌组（卡牌定义 id）
 */
export function staticDecode(src: string, options?: DecodeOptions) {
  const raw = decodeRaw(src);
  if (options?.requireComplete && raw.includes(0)) {
    throw new Error(
      "Incomplete deck: expected 3 characters and 30 action cards",
    );
  }
  const characters = new Array<number>(3); // 保留空位
  for (let i = 0; i < 3; i++) {
    if (raw[i]) {
      characters[i] = shareIdToId(raw[i]!);
    }
  }
  return {
    characters,
    cards: raw
      .slice(3)
      .filter((id) => id !== 0)
      .map(shareIdToId),
  };
}

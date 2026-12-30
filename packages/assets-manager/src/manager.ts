// Copyright (C) 2025 Guyutongxue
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

import type {
  ActionCardRawData,
  CharacterRawData,
  EntityRawData,
  KeywordRawData,
  PlayCost,
  SkillRawData,
} from "./data_types.ts";
import { blobToDataUrl } from "./data_url.ts";
import { getNameSync } from "./names.ts";
import type { CustomData, CustomPlayCost, CustomSkill } from "./custom_data.ts";
import type {
  CharacterTag,
  CommonSkillType,
  Deck,
  EntityTag,
  EntityType,
  PbDiceRequirementType,
} from "@gi-tcg/core";
import { DiceType } from "@gi-tcg/typings";
import { getDeckData, type DeckData } from "./deck_data.ts";
import { getStaticDeckData } from "./static_deck_data.ts";
import {
  DEFAULT_STATIC_DATA_API_BASE_URL,
  DEFAULT_LANGUAGE,
  DEFAULT_VERSION,
} from "./constants.ts";
import { limitFunction } from "p-limit";
import { type Category } from "./data_types.ts";
import { type DecodeOptions, staticDecode, staticEncode } from "./sharing.ts";

export type AnyData =
  CharacterRawData | EntityRawData | KeywordRawData | SkillRawData;

export interface GetDataOptions {}

export interface GetCategoryOptions {
  force?: boolean;
}

export interface GetImageOptions {
  type?: "cardFace" | "icon" | "unspecified";
  thumbnail?: boolean;
}

export interface Progress {
  current: number;
  total: number;
}

export interface PrepareForSyncOptions {}

export type Language = "EN" | "CHS";

export interface AssetsVersionMap {
  readonly [id: number]: string;
  readonly $base: string;
  readonly $category?: string;
}

export type AssetsVersion =
  "beta" | "latest" | (string & {}) | AssetsVersionMap;

export interface OverrideData {
  readonly id: number;
  readonly [prop: string]: unknown;
}

export interface AssetsManagerOption {
  apiBaseUrl: string;
  version: AssetsVersion;
  language: Language;
  customData: CustomData[];
  overrideData: OverrideData[];
  officialDeckCompatible: boolean;
  concurrency: number;
}

const FETCH_OPTION: RequestInit = {
  headers: {
    "X-Gi-Tcg-Assets-Manager": "1",
  },
};

class CategoryVersionRequiredError extends Error {}

export class AssetsManager {
  public readonly language: Language;
  private readonly dataCacheSync = new Map<number, AnyData>();
  private readonly dataCache = new Map<number, Promise<AnyData>>();
  private readonly imageCacheSync = new Map<string, Blob>();
  private readonly imageCache = new Map<string, Promise<Blob>>();
  private readonly customDataNames = new Map<number, string>();
  private readonly customDataImageUrls = new Map<number, string>();
  private readonly dataOverrides = new Map<number, OverrideData>();
  private readonly options: AssetsManagerOption;
  private readonly apiUrl: string;
  private readonly versionMap: AssetsVersionMap;

  private readonly limitedFetch: (
    url: string | URL,
    requestInit?: RequestInit,
  ) => Promise<Response>;

  constructor(options: Partial<AssetsManagerOption> = {}) {
    this.options = {
      apiBaseUrl: DEFAULT_STATIC_DATA_API_BASE_URL,
      language: DEFAULT_LANGUAGE,
      version: DEFAULT_VERSION,
      customData: [],
      overrideData: [],
      officialDeckCompatible: false,
      concurrency: 32,
      ...options,
    };
    this.apiUrl = `${this.options.apiBaseUrl.replace(/\/+$/, "")}/api/v5`;
    for (const override of this.options.overrideData) {
      this.dataOverrides.set(override.id, {
        ...this.dataOverrides.get(override.id),
        ...override,
      });
    }
    if (typeof this.options.version === "string") {
      this.versionMap = {
        $base: this.options.version,
        $category: this.options.version,
      };
    } else {
      this.versionMap = { ...this.options.version };
    }
    this.language = this.options.language;
    for (const data of this.options.customData) {
      this.setupCustomData(data);
    }
    if (this.options.concurrency > 0) {
      this.limitedFetch = limitFunction(fetch, {
        concurrency: this.options.concurrency,
      });
    } else {
      this.limitedFetch = fetch;
    }
  }

  private setupCustomData(data: CustomData) {
    const CHARACTER_TAG_MAP: Partial<Record<CharacterTag, string>> = {
      cryo: "GCG_TAG_ELEMENT_CRYO",
      hydro: "GCG_TAG_ELEMENT_HYDRO",
      pyro: "GCG_TAG_ELEMENT_PYRO",
      electro: "GCG_TAG_ELEMENT_ELECTRO",
      anemo: "GCG_TAG_ELEMENT_ANEMO",
      geo: "GCG_TAG_ELEMENT_GEO",
      dendro: "GCG_TAG_ELEMENT_DENDRO",
      //
      bow: "GCG_TAG_WEAPON_BOW",
      claymore: "GCG_TAG_WEAPON_CLAYMORE",
      catalyst: "GCG_TAG_WEAPON_CATALYST",
      pole: "GCG_TAG_WEAPON_POLE",
      sword: "GCG_TAG_WEAPON_SWORD",
      otherWeapon: "GCG_TAG_WEAPON_NONE",
      //
      mondstadt: "GCG_TAG_NATION_MONDSTADT",
      liyue: "GCG_TAG_NATION_LIYUE",
      inazuma: "GCG_TAG_NATION_INAZUMA",
      sumeru: "GCG_TAG_NATION_SUMERU",
      fontaine: "GCG_TAG_NATION_FONTAINE",
      natlan: "GCG_TAG_NATION_NATLAN",
      // snezhnaya: "GCG_TAG_NATION_SNEZHNAYA",
      //
      hilichurl: "GCG_TAG_CAMP_HILICHURL",
      monster: "GCG_TAG_CAMP_MONSTER",
      fatui: "GCG_TAG_CAMP_FATUI",
      eremite: "GCG_TAG_CAMP_EREMITE",
      sacread: "GCG_TAG_CAMP_SACREAD",
      calamity: "GCG_TAG_CAMP_CALAMITY",
      //
      pneuma: "GCG_TAG_ARKHE_PNEUMA",
      ousia: "GCG_TAG_ARKHE_OUSIA",
    };
    const SKILL_TYPE_MAP: Record<CommonSkillType | "passive", string> = {
      normal: "GCG_SKILL_TAG_A",
      elemental: "GCG_SKILL_TAG_E",
      burst: "GCG_SKILL_TAG_Q",
      technique: "GCG_SKILL_TAG_VEHICLE",
      passive: "GCG_SKILL_TAG_PASSIVE",
    };
    const ENTITY_TAG_MAP: Partial<Record<EntityTag, string>> = {
      weapon: "GCG_TAG_WEAPON",
      bow: "GCG_TAG_WEAPON_BOW",
      catalyst: "GCG_TAG_WEAPON_CATALYST",
      claymore: "GCG_TAG_WEAPON_CLAYMORE",
      pole: "GCG_TAG_WEAPON_POLE",
      sword: "GCG_TAG_WEAPON_SWORD",
      artifact: "GCG_TAG_ARTIFACT",
      talent: "GCG_TAG_TALENT",
      legend: "GCG_TAG_LEGEND",
      food: "GCG_TAG_FOOD",
      resonance: "GCG_TAG_RESONANCE",
      place: "GCG_TAG_PLACE",
      ally: "GCG_TAG_ALLY",
      item: "GCG_TAG_ITEM",
      technique: "GCG_TAG_VEHICLE",
      action: "GCG_TAG_SLOWLY",
      abyss: "",
      adventureSpot: "GCG_TAG_ADVENTURE_PLACE",
    };
    const ENTITY_TYPE_MAP: Record<EntityType, string> = {
      combatStatus: "GCG_CARD_ONSTAGE",
      status: "GCG_CARD_STATE",
      equipment: "GCG_CARD_MODIFY",
      summon: "GCG_CARD_SUMMON",
      support: "GCG_CARD_ASSIST",
      eventCard: "GCG_CARD_EVENT",
    };
    const COST_TYPE_MAP: Partial<Record<PbDiceRequirementType, string>> = {
      [DiceType.Void]: "GCG_COST_DICE_VOID",
      [DiceType.Cryo]: "GCG_COST_DICE_CRYO",
      [DiceType.Hydro]: "GCG_COST_DICE_HYDRO",
      [DiceType.Pyro]: "GCG_COST_DICE_PYRO",
      [DiceType.Electro]: "GCG_COST_DICE_ELECTRO",
      [DiceType.Anemo]: "GCG_COST_DICE_ANEMO",
      [DiceType.Geo]: "GCG_COST_DICE_GEO",
      [DiceType.Dendro]: "GCG_COST_DICE_DENDRO",
      [DiceType.Aligned]: "GCG_COST_DICE_ALIGNED",
      [DiceType.Energy]: "GCG_COST_ENERGY",
      [DiceType.Legend]: "GCG_COST_LEGEND",
    };
    const genCost = (cost: CustomPlayCost[], isLegend: boolean): PlayCost[] => {
      const result: PlayCost[] = [];
      for (const { type, count } of cost) {
        if (type in COST_TYPE_MAP) {
          result.push({
            type: COST_TYPE_MAP[type]!,
            count,
          });
        }
      }
      if (isLegend) {
        result.push({
          type: "GCG_COST_LEGEND",
          count: 1,
        });
      }
      return result;
    };
    const setupSkill = (input: CustomSkill[]): SkillRawData[] => {
      const skills: SkillRawData[] = [];
      for (const skill of input) {
        const data: SkillRawData = {
          id: skill.id,
          type: SKILL_TYPE_MAP[skill.type],
          name: skill.name,
          englishName: "",
          rawDescription: skill.rawDescription,
          description: "",
          playCost: genCost(skill.playCost, false),
          hidden: false,
          keyMap: null,
          iconHash: null,
          icon: null,
          targetList: [],
        };
        this.dataCacheSync.set(skill.id, data);
        this.customDataNames.set(skill.id, skill.name);
        this.customDataImageUrls.set(skill.id, skill.skillIconUrl);
        skills.push(data);
      }
      return skills;
    };
    setupSkill(data.skills);
    for (const ch of data.characters) {
      const data: CharacterRawData & { category: "characters" } = {
        category: "characters",
        id: ch.id,
        name: ch.name,
        englishName: "",
        hp: ch.hp,
        maxEnergy: ch.maxEnergy,
        tags: ch.tags
          .map((tag) => CHARACTER_TAG_MAP[tag])
          .filter((s): s is string => !!s),
        cardFace: "",
        icon: "",
        shareId: ch.obtainable ? Number.MAX_SAFE_INTEGER : null,
        sinceVersion: null,
        storyTitle: null,
        storyText: null,
        subElements: [],
        skills: setupSkill(ch.skills),
      };
      this.dataCacheSync.set(ch.id, data);
      this.customDataNames.set(ch.id, ch.name);
      this.customDataImageUrls.set(ch.id, ch.cardFaceUrl);
    }
    const entityDefaults = {
      shareId: null,
      sinceVersion: null,
      targetList: [],
      relatedCharacterId: null,
      relatedCharacterTags: [],
      storyTitle: null,
      storyText: null,
      rawDynamicDescription: null,
      dynamicDescription: null,
      playCost: [],
      playingDescription: null,
      remainAfterDie: false,
      persistEffectType: null,
      buffType: null,
      hintType: null,
      shownToken: null,
      shownTokenName: null,
      shownIcon: null,
      cardFace: null,
      buffIcon: null,
      buffIconHash: null,
    } satisfies Partial<EntityRawData>;
    for (const et of data.entities) {
      const data: EntityRawData & { category: "entities" } = {
        ...entityDefaults,
        category: "entities",
        id: et.id,
        type: ENTITY_TYPE_MAP[et.type],
        name: et.name,
        englishName: "",
        tags: et.tags
          .map((tag) => ENTITY_TAG_MAP[tag])
          .filter((s): s is string => !!s),
        shareId: et.obtainable ? Number.MAX_SAFE_INTEGER : null,
        playCost: genCost(et.playCost, false),
        rawDynamicDescription: et.rawDynamicDescription ?? null,
        skills: setupSkill(et.skills),
        rawDescription: et.rawDescription,
        rawPlayingDescription: et.rawPlayingDescription ?? null,
        description: "",
        hidden: false,
      };
      this.dataCacheSync.set(et.id, data);
      this.customDataNames.set(et.id, et.name);
      this.customDataImageUrls.set(et.id, et.cardFaceOrBuffIconUrl);
    }
    for (const attachment of data.attachments ?? []) {
      const attachmentData: EntityRawData & { category: "entities" } = {
        ...entityDefaults,
        category: "entities",
        id: attachment.id,
        type: "attachment",
        name: attachment.name,
        englishName: "",
        tags: [...attachment.tags],
        skills: setupSkill(attachment.skills),
        rawDescription: attachment.rawDescription,
        rawPlayingDescription: attachment.rawPlayingDescription ?? null,
        description: "",
        hidden: false,
        remainAfterDie: false,
      };
      if (!this.dataCacheSync.has(attachment.id)) {
        this.dataCacheSync.set(attachment.id, attachmentData);
        this.customDataNames.set(attachment.id, attachment.name);
        this.customDataImageUrls.set(attachment.id, attachment.iconUrl);
      }
    }
  }

  private getDatumVersion(id: number): string {
    return this.versionMap[id] ?? this.versionMap.$base;
  }

  private hasCustomVersionResolution(): boolean {
    return Object.keys(this.versionMap).some(
      (key) => key !== "$base" && key !== "$category",
    );
  }

  private getCategoryVersion(force: boolean): string {
    if (typeof this.versionMap.$category === "string") {
      return this.versionMap.$category;
    }
    if (
      !force &&
      (this.dataOverrides.size > 0 || this.hasCustomVersionResolution())
    ) {
      throw new CategoryVersionRequiredError(
        "Category data requires $category when overrideData or per-ID versions are configured; pass force: true to use $base",
      );
    }
    return this.versionMap.$base;
  }

  private applyDataOverride<T extends { id: number }>(data: T): T {
    const override = this.dataOverrides.get(data.id);
    if (!override) {
      return data;
    }
    return { ...data, ...override } as T;
  }

  async getData(id: number, options: GetDataOptions = {}): Promise<AnyData> {
    if (id < 0) {
      return this.getKeyword(-id, options);
    }
    if (this.dataCacheSync.has(id)) {
      return this.dataCacheSync.get(id)!;
    }
    if (this.dataCache.has(id)) {
      return this.dataCache.get(id)!;
    }
    const version = this.getDatumVersion(id);
    const url = `${this.apiUrl}/datum/${version}/${this.options.language}/${id}`;
    const promise = this.limitedFetch(url, FETCH_OPTION)
      .then((r) => r.json())
      .then((data) => {
        const overriddenData = this.applyDataOverride(data);
        this.dataCacheSync.set(id, overriddenData);
        return overriddenData;
      });
    this.dataCache.set(id, promise);
    return promise;
  }

  async getKeyword(id: number, options: GetDataOptions = {}): Promise<AnyData> {
    if (this.dataCacheSync.has(-id)) {
      return this.dataCacheSync.get(-id)!;
    }
    if (this.dataCache.has(-id)) {
      return this.dataCache.get(-id)!;
    }
    const datumId = -id;
    const version = this.getDatumVersion(datumId);
    const url = `${this.apiUrl}/datum/${version}/${this.options.language}/${datumId}`;
    const promise = this.limitedFetch(url, FETCH_OPTION)
      .then((r) => r.json())
      .then((data) => {
        const overriddenData = this.applyDataOverride(data);
        this.dataCacheSync.set(-id, overriddenData);
        return overriddenData;
      });
    this.dataCache.set(-id, promise);
    return promise;
  }

  async getCategory(
    category: "characters",
    options?: GetCategoryOptions,
  ): Promise<CharacterRawData[]>;
  /** @deprecated Request entities and filter with isActionCard instead. */
  async getCategory(
    category: "action_cards",
    options?: GetCategoryOptions,
  ): Promise<ActionCardRawData[]>;
  async getCategory(
    category: "entities",
    options?: GetCategoryOptions,
  ): Promise<EntityRawData[]>;
  async getCategory(
    category: "keywords",
    options?: GetCategoryOptions,
  ): Promise<KeywordRawData[]>;
  async getCategory(
    category: "all",
    options?: GetCategoryOptions,
  ): Promise<AnyData[]>;
  async getCategory(
    category: Category | "all",
    options?: GetCategoryOptions,
  ): Promise<AnyData[]>;
  async getCategory(
    category: Category | "all",
    options: GetCategoryOptions = {},
  ): Promise<AnyData[]> {
    const version = this.getCategoryVersion(options.force ?? false);
    const apiCategory = category === "action_cards" ? "entities" : category;
    const dataUrl = `${this.apiUrl}/data/${version}/${this.options.language}/${apiCategory}`;
    const { data } = await this.limitedFetch(dataUrl, FETCH_OPTION).then((r) =>
      r.json(),
    );
    return category === "action_cards" ? data.filter(isActionCard) : data;
  }

  async getImage(id: number, options: GetImageOptions = {}): Promise<Blob> {
    const type = options.type ?? "unspecified";
    const cacheKey = `${id}-${type}-${options.thumbnail ? "thumb" : "full"}`;
    if (this.imageCacheSync.has(cacheKey)) {
      return this.imageCacheSync.get(cacheKey)!;
    }
    if (this.imageCache.has(cacheKey)) {
      return this.imageCache.get(cacheKey)!;
    }
    const url = this.getImageUrlSync(id, options);
    const promise = this.limitedFetch(url, FETCH_OPTION)
      .then((r) => r.blob())
      .then((blob) => {
        this.imageCacheSync.set(cacheKey, blob);
        return blob;
      });
    this.imageCache.set(cacheKey, promise);
    return promise;
  }

  async getRawImage(imageName: string): Promise<Blob> {
    const cacheKey = `raw-${imageName}`;
    if (this.imageCacheSync.has(cacheKey)) {
      return this.imageCacheSync.get(cacheKey)!;
    }
    if (this.imageCache.has(cacheKey)) {
      return this.imageCache.get(cacheKey)!;
    }
    const url = `${this.apiUrl}/image/raw/${imageName}`;
    const promise = this.limitedFetch(url, FETCH_OPTION)
      .then((r) => r.blob())
      .then((blob) => {
        this.imageCacheSync.set(cacheKey, blob);
        return blob;
      });
    this.imageCache.set(cacheKey, promise);
    return promise;
  }

  getImageUrlSync(id: number, options: GetImageOptions = {}): string {
    const customUrl = this.customDataImageUrls.get(id);
    return typeof customUrl === "undefined"
      ? this.getOfficialImageUrlSync(id, options)
      : this.resolveCustomImageUrl(customUrl, options);
  }

  resolveCustomImageUrl(url: string, options: GetImageOptions = {}): string {
    const imageId = url.match(/^id:\/\/(\d+)$/)?.[1];
    if (typeof imageId !== "undefined") {
      return this.getOfficialImageUrlSync(Number(imageId), options);
    }
    return url.startsWith("name://")
      ? this.getRawImageUrlSync(url.slice("name://".length))
      : url;
  }

  private getOfficialImageUrlSync(
    id: number,
    options: GetImageOptions,
  ): string {
    const searchParams = new URLSearchParams({
      thumbnail: String(options.thumbnail ?? false),
      type: options.type ?? "unspecified",
    });
    return `${this.apiUrl}/image/${id}?${searchParams}`;
  }

  getRawImageUrlSync(imageName: string): string {
    return `${this.apiUrl}/image/raw/${imageName}`;
  }

  async getImageUrl(
    id: number,
    options: GetImageOptions = {},
  ): Promise<string> {
    if (this.customDataImageUrls.has(id)) {
      return this.getImageUrlSync(id, options);
    }
    const blob = await this.getImage(id, options);
    return blobToDataUrl(blob);
  }

  async getRawImageUrl(imageName: string): Promise<string> {
    const blob = await this.getRawImage(imageName);
    return blobToDataUrl(blob);
  }

  getNameSync(id: number): string | undefined {
    const overrideName = this.dataOverrides.get(id)?.name as string | undefined;
    return (
      this.customDataNames.get(id) ??
      overrideName ??
      this.dataCacheSync.get(id)?.name ??
      getNameSync(this.language, id)
    );
  }

  async prepareForSync(options: PrepareForSyncOptions = {}): Promise<void> {
    if (this.preparedSyncData) {
      return this.preparedSyncData;
    }
    await this.prepareSyncData();
  }

  private preparedSyncData: Promise<void> | undefined;
  private prepareSyncData() {
    return (this.preparedSyncData ??= (async () => {
      let data: AnyData[];
      try {
        data = await this.getCategory("all", { force: false });
      } catch (error) {
        if (error instanceof CategoryVersionRequiredError) {
          return;
        }
        throw error;
      }
      // Data
      for (const d of data) {
        if (!this.dataCacheSync.has(d.id)) {
          this.dataCacheSync.set(d.id, this.applyDataOverride(d));
        }
      }
    })());
  }

  getDataSync(id: number): AnyData {
    const data = this.dataCacheSync.get(id);
    if (!data) {
      throw new Error(`Data not found for ID ${id}`);
    }
    return data;
  }

  async getDeckData(): Promise<DeckData> {
    if (this.options.officialDeckCompatible) {
      return getStaticDeckData();
    }
    await this.prepareForSync();
    const characters = this.dataCacheSync
      .values()
      .filter((data: any) => data.category === "characters")
      .toArray() as CharacterRawData[];
    const actionCards = this.dataCacheSync
      .values()
      .filter((data: any) => data.category === "entities")
      .toArray() as EntityRawData[];
    return getDeckData(characters, actionCards);
  }

  encode(deck: Deck) {
    if (this.options.officialDeckCompatible) {
      return staticEncode(deck);
    }
    throw new Error(`Unsupported`);
  }
  decode(code: string, options?: DecodeOptions) {
    return staticDecode(code, options);
  }
}

function isActionCard(data: { type?: string }): boolean {
  return (
    data.type === "GCG_CARD_EVENT" ||
    data.type === "GCG_CARD_MODIFY" ||
    data.type === "GCG_CARD_ASSIST"
  );
}

export const DEFAULT_ASSETS_MANAGER = new AssetsManager({
  officialDeckCompatible: true,
});

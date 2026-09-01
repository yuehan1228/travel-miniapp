import type {
  Destination,
  GeoPoint,
  Poi,
  PoiCategory,
  PoiSearchInput,
  PoiSummary
} from '@travel-miniapp/schemas';
import { AppError } from '../../errors.js';
import type { MapProvider } from '../../providers/map/map-provider.js';
import type { PoiRepository } from './poi.repository.js';
import type { NewPoiRecord, PoiRecord } from '../../db/schema/pois.js';

export interface PoiServiceOptions {
  providerName?: string;
  poiTtlDays?: number;
}

export function recordToPoi(record: PoiRecord): Poi {
  return {
    id: record.id,
    provider: record.provider,
    providerPoiId: record.providerPoiId,
    cityAdcode: record.cityAdcode,
    cityName: record.cityName,
    name: record.name,
    address: record.address,
    location: {
      latitude: Number(record.latitude),
      longitude: Number(record.longitude)
    },
    category: record.category as PoiCategory,
    description: record.description ?? null,
    businessHours: (record.businessHours as any) ?? null,
    rating: record.rating ? Number(record.rating) : null,
    images: Array.isArray(record.images) ? record.images : [],
    tags: Array.isArray(record.tags) ? record.tags : [],
    sourceUpdatedAt: record.updatedAt ? record.updatedAt.toISOString() : undefined
  };
}

export function poiToSummary(poi: Poi | PoiRecord): PoiSummary {
  if ('latitude' in poi) {
    return {
      providerPoiId: poi.providerPoiId,
      name: poi.name,
      address: poi.address,
      location: {
        latitude: Number(poi.latitude),
        longitude: Number(poi.longitude)
      },
      category: poi.category as PoiCategory,
      rating: poi.rating ? Number(poi.rating) : null,
      images: Array.isArray(poi.images) ? poi.images : [],
      tags: Array.isArray(poi.tags) ? poi.tags : []
    };
  }

  return {
    providerPoiId: poi.providerPoiId,
    name: poi.name,
    address: poi.address,
    location: poi.location,
    category: poi.category,
    rating: poi.rating,
    images: poi.images,
    tags: poi.tags
  };
}

export class PoiService {
  private readonly providerName: string;
  private readonly poiTtlDays: number;

  constructor(
    private readonly mapProvider: MapProvider,
    private readonly poiRepo: PoiRepository,
    options: PoiServiceOptions = {}
  ) {
    this.providerName = options.providerName ?? 'amap';
    this.poiTtlDays = options.poiTtlDays ?? 7; // POI 缓存默认 7 天
  }

  async searchPois(input: PoiSearchInput, forceRefresh = false): Promise<PoiSummary[]> {
    let adcode = input.adcode;
    let cityName = input.destination;

    // 1. 若未传入 adcode 但传入了 destination，先规范化获取 adcode 与城市名
    if (!adcode && input.destination) {
      const dest = await this.mapProvider.normalizeDestination(input.destination);
      adcode = dest.adcode;
      cityName = dest.name;
    }

    if (!adcode) {
      throw new AppError('VALIDATION_ERROR', 400, 'Either destination or adcode must be provided');
    }

    const now = new Date();
    const pageSize = input.pageSize ?? 20;

    // 2. 检查缓存 (Cache-Aside)
    if (!forceRefresh) {
      const cachedRecords = input.keyword
        ? await this.poiRepo.findFreshPoisByKeyword(adcode, input.keyword, input.category, now, pageSize)
        : await this.poiRepo.findFreshPois(adcode, input.category, now, pageSize);

      if (cachedRecords.length > 0) {
        return cachedRecords.map((r) => poiToSummary(r));
      }
    }

    // 3. 缓存未命中或强制刷新：调用 Provider 获取（异常时自动降级到历史 stale 缓存）
    let freshPois: Poi[] = [];
    try {
      freshPois = await this.mapProvider.searchPois({
        destination: cityName,
        adcode,
        keyword: input.keyword,
        category: input.category,
        page: input.page ?? 1,
        pageSize
      });
    } catch (err: unknown) {
      // 若 Provider 失败，尝试降级读取允许 stale 的历史 POI 缓存
      const staleRecords = input.keyword
        ? await this.poiRepo.findPoisAllowStaleByKeyword(adcode, input.keyword, input.category, pageSize)
        : await this.poiRepo.findPoisAllowStale(adcode, input.category, pageSize);

      if (staleRecords.length > 0) {
        return staleRecords.map((r) => {
          const summary = poiToSummary(r);
          (summary as any).isStale = true;
          return summary;
        });
      }
      throw err;
    }

    if (freshPois.length === 0) {
      return [];
    }

    // 4. 将 Provider 结果存入数据库
    const expiresAt = new Date(now.getTime() + this.poiTtlDays * 24 * 3600 * 1000);
    const newRecords: NewPoiRecord[] = freshPois.map((p) => ({
      provider: p.provider,
      providerPoiId: p.providerPoiId,
      cityAdcode: p.cityAdcode || adcode!,
      cityName: p.cityName || cityName || '未知城市',
      name: p.name,
      address: p.address,
      latitude: p.location.latitude.toFixed(6),
      longitude: p.location.longitude.toFixed(6),
      category: p.category,
      description: p.description ?? null,
      businessHours: p.businessHours ?? null,
      rating: p.rating !== null ? p.rating.toFixed(1) : null,
      images: p.images,
      tags: p.tags,
      rawPayload: null,
      fetchedAt: now,
      expiresAt,
      createdAt: now,
      updatedAt: now
    }));

    await this.poiRepo.upsertPois(newRecords);

    return freshPois.map((p) => poiToSummary(p));
  }

  async getPoiDetail(providerPoiId: string): Promise<Poi | null> {
    const now = new Date();

    // 1. 查 DB 缓存
    const cached = await this.poiRepo.findFreshPoiById(this.providerName, providerPoiId, now);
    if (cached) {
      return recordToPoi(cached);
    }

    // 2. 查 Provider（失败时降级到 stale 缓存）
    let freshPoi: Poi | null = null;
    try {
      freshPoi = await this.mapProvider.getPoi(providerPoiId);
    } catch (err: unknown) {
      const stale = await this.poiRepo.findPoiByIdAllowStale(this.providerName, providerPoiId);
      if (stale) {
        const p = recordToPoi(stale);
        (p as any).isStale = true;
        return p;
      }
      throw err;
    }

    if (!freshPoi) {
      return null;
    }

    // 3. 写入 DB 缓存
    const expiresAt = new Date(now.getTime() + this.poiTtlDays * 24 * 3600 * 1000);
    await this.poiRepo.upsertPois([
      {
        provider: freshPoi.provider,
        providerPoiId: freshPoi.providerPoiId,
        cityAdcode: freshPoi.cityAdcode,
        cityName: freshPoi.cityName,
        name: freshPoi.name,
        address: freshPoi.address,
        latitude: freshPoi.location.latitude.toFixed(6),
        longitude: freshPoi.location.longitude.toFixed(6),
        category: freshPoi.category,
        description: freshPoi.description ?? null,
        businessHours: freshPoi.businessHours ?? null,
        rating: freshPoi.rating !== null ? freshPoi.rating.toFixed(1) : null,
        images: freshPoi.images,
        tags: freshPoi.tags,
        rawPayload: null,
        fetchedAt: now,
        expiresAt,
        createdAt: now,
        updatedAt: now
      }
    ]);

    return freshPoi;
  }
}

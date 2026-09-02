import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client.js';
import {
  climateNormals,
  weatherCache,
  type ClimateNormalRecord,
  type NewClimateNormalRecord,
  type NewWeatherCacheRecord,
  type WeatherCacheRecord
} from '../../db/schema/weather.js';

export class WeatherRepository {
  constructor(private readonly db: DatabaseClient) {}

  /**
   * 查询指定 provider、locationKey、且在 dates 范围内未过期的天气缓存
   */
  async findFreshCache(
    provider: string,
    locationKey: string,
    dates: string[],
    now: Date = new Date()
  ): Promise<WeatherCacheRecord[]> {
    if (dates.length === 0) {
      return [];
    }

    return this.db
      .select()
      .from(weatherCache)
      .where(
        and(
          eq(weatherCache.provider, provider),
          eq(weatherCache.locationKey, locationKey),
          inArray(weatherCache.weatherDate, dates),
          inArray(weatherCache.weatherType, ['forecast', 'climate_reference']),
          gt(weatherCache.expiresAt, now)
        )
      );
  }

  /**
   * 查询指定 provider、locationKey、且在 dates 范围内的天气缓存（包含已过期记录）
   */
  async findStaleCache(
    provider: string,
    locationKey: string,
    dates: string[]
  ): Promise<WeatherCacheRecord[]> {
    if (dates.length === 0) {
      return [];
    }

    return this.db
      .select()
      .from(weatherCache)
      .where(
        and(
          eq(weatherCache.provider, provider),
          eq(weatherCache.locationKey, locationKey),
          inArray(weatherCache.weatherDate, dates)
        )
      );
  }

  /**
   * 批量保存/刷新天气缓存（使用 PostgreSQL upsert）
   */
  async upsertWeatherCache(records: NewWeatherCacheRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }

    await this.db
      .insert(weatherCache)
      .values(records)
      .onConflictDoUpdate({
        target: [
          weatherCache.provider,
          weatherCache.locationKey,
          weatherCache.weatherDate,
          weatherCache.weatherType
        ],
        set: {
          payload: sql`excluded.payload`,
          sourceUpdatedAt: sql`excluded.source_updated_at`,
          fetchedAt: sql`excluded.fetched_at`,
          expiresAt: sql`excluded.expires_at`
        }
      });
  }

  /**
   * 查询指定月份的气候常年值（可指定版本或默认取最新导入版本）
   */
  async findClimateNormal(
    locationKey: string,
    month: number,
    version?: string
  ): Promise<ClimateNormalRecord | null> {
    const conditions = [
      eq(climateNormals.locationKey, locationKey),
      eq(climateNormals.month, month)
    ];

    if (version) {
      conditions.push(eq(climateNormals.version, version));
    }

    const rows = await this.db
      .select()
      .from(climateNormals)
      .where(and(...conditions))
      .orderBy(desc(climateNormals.importedAt))
      .limit(1);

    return rows[0] ?? null;
  }

  /**
   * 批量导入气候常年值数据
   */
  async insertClimateNormals(records: NewClimateNormalRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }

    await this.db
      .insert(climateNormals)
      .values(records)
      .onConflictDoUpdate({
        target: [
          climateNormals.locationKey,
          climateNormals.month,
          climateNormals.version
        ],
        set: {
          payload: sql`excluded.payload`,
          sourceName: sql`excluded.source_name`,
          sourceUrl: sql`excluded.source_url`,
          referencePeriod: sql`excluded.reference_period`,
          importedAt: sql`excluded.imported_at`
        }
      });
  }
}

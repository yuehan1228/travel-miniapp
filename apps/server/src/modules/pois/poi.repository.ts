import { and, eq, gte, ilike, or } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client.js';
import { pois, type NewPoiRecord, type PoiRecord } from '../../db/schema/pois.js';

export class PoiRepository {
  constructor(private readonly db: DatabaseClient) {}

  async findFreshPois(
    cityAdcode: string,
    category?: string,
    now: Date = new Date(),
    limit = 50
  ): Promise<PoiRecord[]> {
    const conditions = [
      eq(pois.cityAdcode, cityAdcode),
      gte(pois.expiresAt, now)
    ];

    if (category) {
      conditions.push(eq(pois.category, category));
    }

    return this.db
      .select()
      .from(pois)
      .where(and(...conditions))
      .limit(limit);
  }

  async findPoisAllowStale(
    cityAdcode: string,
    category?: string,
    limit = 50
  ): Promise<PoiRecord[]> {
    const conditions = [eq(pois.cityAdcode, cityAdcode)];

    if (category) {
      conditions.push(eq(pois.category, category));
    }

    return this.db
      .select()
      .from(pois)
      .where(and(...conditions))
      .limit(limit);
  }

  async findFreshPoisByKeyword(
    cityAdcode: string,
    keyword: string,
    category?: string,
    now: Date = new Date(),
    limit = 50
  ): Promise<PoiRecord[]> {
    const trimmedKeyword = keyword.trim();
    const searchPattern = `%${trimmedKeyword}%`;

    const conditions = [
      eq(pois.cityAdcode, cityAdcode),
      gte(pois.expiresAt, now),
      or(ilike(pois.name, searchPattern), ilike(pois.address, searchPattern))
    ];

    if (category) {
      conditions.push(eq(pois.category, category));
    }

    return this.db
      .select()
      .from(pois)
      .where(and(...conditions))
      .limit(limit);
  }

  async findPoisAllowStaleByKeyword(
    cityAdcode: string,
    keyword: string,
    category?: string,
    limit = 50
  ): Promise<PoiRecord[]> {
    const trimmedKeyword = keyword.trim();
    const searchPattern = `%${trimmedKeyword}%`;

    const conditions = [
      eq(pois.cityAdcode, cityAdcode),
      or(ilike(pois.name, searchPattern), ilike(pois.address, searchPattern))
    ];

    if (category) {
      conditions.push(eq(pois.category, category));
    }

    return this.db
      .select()
      .from(pois)
      .where(and(...conditions))
      .limit(limit);
  }

  async findFreshPoiById(
    provider: string,
    providerPoiId: string,
    now: Date = new Date()
  ): Promise<PoiRecord | null> {
    const result = await this.db
      .select()
      .from(pois)
      .where(
        and(
          eq(pois.provider, provider),
          eq(pois.providerPoiId, providerPoiId),
          gte(pois.expiresAt, now)
        )
      )
      .limit(1);

    return result[0] ?? null;
  }

  async findPoiByIdAllowStale(
    provider: string,
    providerPoiId: string
  ): Promise<PoiRecord | null> {
    const result = await this.db
      .select()
      .from(pois)
      .where(
        and(
          eq(pois.provider, provider),
          eq(pois.providerPoiId, providerPoiId)
        )
      )
      .limit(1);

    return result[0] ?? null;
  }

  async upsertPois(records: NewPoiRecord[]): Promise<void> {
    if (records.length === 0) return;

    for (const record of records) {
      await this.db
        .insert(pois)
        .values(record)
        .onConflictDoUpdate({
          target: [pois.provider, pois.providerPoiId],
          set: {
            name: record.name,
            address: record.address,
            latitude: record.latitude,
            longitude: record.longitude,
            category: record.category,
            description: record.description,
            businessHours: record.businessHours,
            rating: record.rating,
            images: record.images,
            tags: record.tags,
            rawPayload: record.rawPayload,
            fetchedAt: record.fetchedAt,
            expiresAt: record.expiresAt,
            updatedAt: new Date()
          }
        });
    }
  }
}

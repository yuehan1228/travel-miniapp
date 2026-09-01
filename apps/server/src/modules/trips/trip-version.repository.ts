import { and, eq, sql } from 'drizzle-orm';
import type { TripPlan } from '@travel-miniapp/schemas';
import type { DatabaseClient } from '../../db/client.js';
import { AppError } from '../../errors.js';
import {
  tripDays,
  tripItems,
  trips,
  tripVersions,
  type TripVersion
} from '../../db/schema/trips.js';

export interface SaveTripVersionInput {
  tripId: string;
  plan: TripPlan;
  version?: number;
  changeType?: 'initial' | 'regenerate_day' | 'replace_item' | 'adjust';
  sourceVersion?: number | null;
  promptVersion?: string;
  createdBy?: string | null;
  requestSnapshot?: Record<string, unknown>;
}

export interface CreateTripVersionCasInput {
  tripId: string;
  expectedCurrentVersion: number;
  plan: TripPlan;
  changeType: 'initial' | 'regenerate_day' | 'replace_item' | 'adjust';
  sourceVersion?: number | null;
  promptVersion?: string;
  createdBy?: string | null;
  requestSnapshot?: Record<string, unknown>;
}

function parseUuidOrNull(val?: string | null): string | null {
  if (!val) return null;
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuidRegex.test(val) ? val : null;
}

export async function findTripVersionByTripIdAndVersion(
  db: DatabaseClient,
  tripId: string,
  version: number
): Promise<TripVersion | null> {
  const [record] = await db
    .select()
    .from(tripVersions)
    .where(and(eq(tripVersions.tripId, tripId), eq(tripVersions.version, version)))
    .limit(1);

  return record ?? null;
}

export async function listTripVersionsByTripId(
  db: DatabaseClient,
  tripId: string
): Promise<TripVersion[]> {
  return await db
    .select()
    .from(tripVersions)
    .where(eq(tripVersions.tripId, tripId))
    .orderBy(tripVersions.version);
}

/**
 * 基于 Compare-And-Set (CAS) 机制创建新版本并更新 Trip currentVersion。
 * 1. 验证当前 Trip 的 currentVersion 与 expectedCurrentVersion 一致，否则抛出 VERSION_CONFLICT (409)。
 * 2. 目标版本号递增（expectedCurrentVersion + 1），并将 sourceVersion 设为变更基线版本。
 * 3. 事务原子写入 trip_versions, trip_days, trip_items，并 CAS 条件更新 trips 表。
 * 4. 历史版本完全保持只读不可变。
 */
export async function createTripVersionCasTransaction(
  db: DatabaseClient,
  input: CreateTripVersionCasInput
): Promise<TripVersion> {
  const promptVersion = input.promptVersion ?? '2026-08-31.v1';
  const now = new Date();

  return await db.transaction(async (tx) => {
    // 1. 读取并校验当前 Trip 与版本基线
    const [trip] = await tx
      .select()
      .from(trips)
      .where(and(eq(trips.id, input.tripId), sql`${trips.deletedAt} IS NULL`))
      .limit(1);

    if (!trip) {
      throw new AppError('TRIP_NOT_FOUND', 404, 'Trip not found');
    }

    if (trip.currentVersion !== input.expectedCurrentVersion) {
      throw new AppError(
        'VERSION_CONFLICT',
        409,
        `Version conflict: trip current version is ${trip.currentVersion}, expected ${input.expectedCurrentVersion}`
      );
    }

    const targetVersion = input.expectedCurrentVersion + 1;
    const sourceVersion = input.sourceVersion !== undefined ? input.sourceVersion : input.expectedCurrentVersion;

    // 2. 写入 trip_versions
    const [versionRecord] = await tx
      .insert(tripVersions)
      .values({
        tripId: input.tripId,
        version: targetVersion,
        sourceVersion: sourceVersion !== null && sourceVersion !== undefined && sourceVersion > 0 ? sourceVersion : null,
        changeType: input.changeType,
        requestSnapshot: input.requestSnapshot ?? {},
        planSnapshot: input.plan as any,
        promptVersion,
        createdBy: input.createdBy ?? null,
        createdAt: now
      })
      .returning();

    // 3. 写入 trip_days 与 trip_items 快照
    for (const day of input.plan.days) {
      const matchingWeather = input.plan.weather?.find((w) => w.date === day.date) ?? {};

      const [dayRecord] = await tx
        .insert(tripDays)
        .values({
          tripVersionId: versionRecord.id,
          dayIndex: day.dayIndex,
          tripDate: day.date as any,
          summary: day.summary,
          weatherSnapshot: matchingWeather as any
        })
        .returning();

      for (let sortOrder = 0; sortOrder < day.items.length; sortOrder++) {
        const item = day.items[sortOrder];
        await tx.insert(tripItems).values({
          tripDayId: dayRecord.id,
          sortOrder,
          itemType: item.type,
          poiId: parseUuidOrNull(item.poiId),
          providerPoiId: item.poiId ?? null,
          nameSnapshot: item.name,
          addressSnapshot: item.address ?? null,
          locationSnapshot: item.location ? (item.location as any) : null,
          startTime: item.startTime,
          endTime: item.endTime,
          description: item.description ?? null,
          recommendationReason: item.recommendationReason ?? null,
          estimatedCost: item.estimatedCostCny !== undefined ? item.estimatedCostCny.toFixed(2) : null,
          costBasis: item.costBasis ?? 'unknown',
          businessHoursStatus: item.businessHoursStatus ?? 'unknown',
          transportToNext: item.transportToNext ? (item.transportToNext as any) : null,
          tips: (item.tips as any) ?? []
        });
      }
    }

    // 4. CAS 条件更新 trips 表
    const updatedTrips = await tx
      .update(trips)
      .set({
        currentVersion: targetVersion,
        status: 'ready',
        updatedAt: now
      })
      .where(and(eq(trips.id, input.tripId), eq(trips.currentVersion, input.expectedCurrentVersion)))
      .returning();

    if (updatedTrips.length === 0) {
      throw new AppError('VERSION_CONFLICT', 409, 'Concurrent version update collision');
    }

    return versionRecord;
  });
}


/**
 * 单事务原子保存 TripVersion, TripDays 与 TripItems，并更新 Trip 的 currentVersion 与 status 为 ready。
 * 具备幂等性：同 tripId + version 重复调用时不创建多余版本，并安全返回已有版本。
 */
export async function saveTripVersionTransaction(
  db: DatabaseClient,
  input: SaveTripVersionInput
): Promise<TripVersion> {
  const targetVersion = input.version ?? 1;
  const changeType = input.changeType ?? 'initial';
  const promptVersion = input.promptVersion ?? '2026-08-31.v1';
  const now = new Date();

  return await db.transaction(async (tx) => {
    // 1. 幂等性检查：若该版本已存在，直接返回现有版本，不产生重复版本
    const [existing] = await tx
      .select()
      .from(tripVersions)
      .where(and(eq(tripVersions.tripId, input.tripId), eq(tripVersions.version, targetVersion)))
      .limit(1);

    if (existing) {
      await tx
        .update(trips)
        .set({
          currentVersion: targetVersion,
          status: 'ready',
          updatedAt: now
        })
        .where(eq(trips.id, input.tripId));

      return existing;
    }

    // 2. 写入 trip_versions
    const [versionRecord] = await tx
      .insert(tripVersions)
      .values({
        tripId: input.tripId,
        version: targetVersion,
        sourceVersion: input.sourceVersion ?? null,
        changeType,
        requestSnapshot: input.requestSnapshot ?? {},
        planSnapshot: input.plan as any,
        promptVersion,
        createdBy: input.createdBy ?? null,
        createdAt: now
      })
      .returning();

    // 3. 写入 trip_days 与 trip_items
    for (const day of input.plan.days) {
      const matchingWeather = input.plan.weather?.find((w) => w.date === day.date) ?? {};

      const [dayRecord] = await tx
        .insert(tripDays)
        .values({
          tripVersionId: versionRecord.id,
          dayIndex: day.dayIndex,
          tripDate: day.date as any,
          summary: day.summary,
          weatherSnapshot: matchingWeather as any
        })
        .returning();

      for (let sortOrder = 0; sortOrder < day.items.length; sortOrder++) {
        const item = day.items[sortOrder];
        await tx.insert(tripItems).values({
          tripDayId: dayRecord.id,
          sortOrder,
          itemType: item.type,
          poiId: parseUuidOrNull(item.poiId),
          providerPoiId: item.poiId ?? null,
          nameSnapshot: item.name,
          addressSnapshot: item.address ?? null,
          locationSnapshot: item.location ? (item.location as any) : null,
          startTime: item.startTime,
          endTime: item.endTime,
          description: item.description ?? null,
          recommendationReason: item.recommendationReason ?? null,
          estimatedCost: item.estimatedCostCny !== undefined ? item.estimatedCostCny.toFixed(2) : null,
          costBasis: item.costBasis ?? 'unknown',
          businessHoursStatus: item.businessHoursStatus ?? 'unknown',
          transportToNext: item.transportToNext ? (item.transportToNext as any) : null,
          tips: (item.tips as any) ?? []
        });
      }
    }

    // 4. 更新 trips 表的 currentVersion 与 status 为 ready
    await tx
      .update(trips)
      .set({
        currentVersion: targetVersion,
        status: 'ready',
        updatedAt: now
      })
      .where(eq(trips.id, input.tripId));

    return versionRecord;
  });
}


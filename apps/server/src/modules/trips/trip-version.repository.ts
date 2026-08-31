import { and, eq } from 'drizzle-orm';
import type { TripPlan } from '@travel-miniapp/schemas';
import type { DatabaseClient } from '../../db/client.js';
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


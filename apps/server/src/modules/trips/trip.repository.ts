import { and, desc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client.js';
import {
  tripDays,
  tripItems,
  trips,
  tripVersions,
  type NewTripDay,
  type NewTripItem,
  type Trip,
  type TripDay,
  type TripItem,
  type TripVersion
} from '../../db/schema/trips.js';

export interface CreateTripDraftInput {
  userId: string;
  destinationName: string;
  destinationAdcode: string;
  destinationCityCode: string;
  destinationLatitude: number;
  destinationLongitude: number;
  startDate: string;
  endDate: string;
  peopleCount: number;
  departureCity?: string | null;
  budgetTotal?: string | null;
  preferences: string[];
  pace: string;
  transportPreference: string;
  additionalRequirements?: string | null;
}

export interface ListTripsOptions {
  limit?: number;
  cursorUpdatedAt?: Date;
  cursorId?: string;
  favorite?: boolean;
}

export interface SaveTripItemInput {
  sortOrder: number;
  itemType: string;
  poiId?: string | null;
  nameSnapshot: string;
  addressSnapshot?: string | null;
  locationSnapshot?: { latitude: number; longitude: number } | null;
  startTime: string;
  endTime: string;
  description?: string | null;
  recommendationReason?: string | null;
  estimatedCost?: string | null;
  costBasis?: string | null;
  businessHoursStatus?: string | null;
  transportToNext?: unknown | null;
  tips?: string[];
}

export interface SaveTripDayInput {
  dayIndex: number;
  tripDate: string;
  summary: string;
  weatherSnapshot: unknown;
  items: SaveTripItemInput[];
}

export interface SaveTripVersionInput {
  tripId: string;
  userId: string;
  version: number;
  sourceVersion?: number | null;
  changeType?: string;
  requestSnapshot: unknown;
  planSnapshot: unknown;
  promptVersion: string;
  days: SaveTripDayInput[];
}

export async function createTripDraft(
  db: DatabaseClient,
  input: CreateTripDraftInput
): Promise<Trip> {
  const now = new Date();

  const [trip] = await db
    .insert(trips)
    .values({
      userId: input.userId,
      destinationName: input.destinationName,
      destinationAdcode: input.destinationAdcode,
      destinationCityCode: input.destinationCityCode,
      destinationLatitude: input.destinationLatitude,
      destinationLongitude: input.destinationLongitude,
      startDate: input.startDate,
      endDate: input.endDate,
      peopleCount: input.peopleCount,
      departureCity: input.departureCity ?? null,
      budgetTotal: input.budgetTotal ?? null,
      preferences: input.preferences,
      pace: input.pace,
      transportPreference: input.transportPreference,
      additionalRequirements: input.additionalRequirements ?? null,
      status: 'draft',
      currentVersion: 0,
      createdAt: now,
      updatedAt: now
    })
    .returning();

  return trip;
}

export async function findTripById(
  db: DatabaseClient,
  tripId: string
): Promise<Trip | null> {
  const [trip] = await db
    .select()
    .from(trips)
    .where(and(eq(trips.id, tripId), isNull(trips.deletedAt)))
    .limit(1);

  return trip ?? null;
}

export async function findTripByIdAndUserId(
  db: DatabaseClient,
  tripId: string,
  userId: string
): Promise<Trip | null> {
  const [trip] = await db
    .select()
    .from(trips)
    .where(and(eq(trips.id, tripId), eq(trips.userId, userId), isNull(trips.deletedAt)))
    .limit(1);

  return trip ?? null;
}

export async function listTripsByUserId(
  db: DatabaseClient,
  userId: string,
  options: ListTripsOptions = {}
): Promise<Trip[]> {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);

  let whereClause = and(eq(trips.userId, userId), isNull(trips.deletedAt));

  if (options.favorite) {
    whereClause = and(
      whereClause,
      sql`EXISTS (SELECT 1 FROM favorites WHERE favorites.trip_id = ${trips.id} AND favorites.user_id = ${userId})`
    );
  }

  if (options.cursorUpdatedAt && options.cursorId) {
    const cursorCondition = or(
      lt(trips.updatedAt, options.cursorUpdatedAt),
      and(eq(trips.updatedAt, options.cursorUpdatedAt), lt(trips.id, options.cursorId))
    );
    whereClause = and(whereClause, cursorCondition);
  }

  return db
    .select()
    .from(trips)
    .where(whereClause)
    .orderBy(desc(trips.updatedAt), desc(trips.id))
    .limit(limit);
}

export async function softDeleteTrip(
  db: DatabaseClient,
  tripId: string,
  userId: string
): Promise<boolean> {
  const now = new Date();

  const result = await db
    .update(trips)
    .set({
      deletedAt: now,
      updatedAt: now
    })
    .where(and(eq(trips.id, tripId), eq(trips.userId, userId), isNull(trips.deletedAt)))
    .returning({ id: trips.id });

  return result.length > 0;
}

export async function updateTripShareToken(
  db: DatabaseClient,
  tripId: string,
  shareToken: string | null
): Promise<Trip | null> {
  const [trip] = await db
    .update(trips)
    .set({
      shareToken,
      updatedAt: new Date()
    })
    .where(and(eq(trips.id, tripId), isNull(trips.deletedAt)))
    .returning();

  return trip ?? null;
}

export async function saveTripVersionTransaction(
  db: DatabaseClient,
  input: SaveTripVersionInput
): Promise<TripVersion> {
  return db.transaction(async (tx) => {
    const [version] = await tx
      .insert(tripVersions)
      .values({
        tripId: input.tripId,
        version: input.version,
        sourceVersion: input.sourceVersion ?? null,
        changeType: input.changeType ?? 'initial',
        requestSnapshot: input.requestSnapshot,
        planSnapshot: input.planSnapshot,
        promptVersion: input.promptVersion,
        createdBy: input.userId,
        createdAt: new Date()
      })
      .returning();

    for (const dayInput of input.days) {
      const [day] = await tx
        .insert(tripDays)
        .values({
          tripVersionId: version.id,
          dayIndex: dayInput.dayIndex,
          tripDate: dayInput.tripDate,
          summary: dayInput.summary,
          weatherSnapshot: dayInput.weatherSnapshot
        })
        .returning();

      if (dayInput.items && dayInput.items.length > 0) {
        const itemValues: NewTripItem[] = dayInput.items.map((item) => ({
          tripDayId: day.id,
          sortOrder: item.sortOrder,
          itemType: item.itemType,
          poiId: item.poiId ?? null,
          nameSnapshot: item.nameSnapshot,
          addressSnapshot: item.addressSnapshot ?? null,
          locationSnapshot: item.locationSnapshot ?? null,
          startTime: item.startTime,
          endTime: item.endTime,
          description: item.description ?? null,
          recommendationReason: item.recommendationReason ?? null,
          estimatedCost: item.estimatedCost ?? null,
          costBasis: item.costBasis ?? null,
          businessHoursStatus: item.businessHoursStatus ?? null,
          transportToNext: item.transportToNext ?? null,
          tips: item.tips ?? []
        }));

        await tx.insert(tripItems).values(itemValues);
      }
    }

    await tx
      .update(trips)
      .set({
        currentVersion: input.version,
        status: 'ready',
        updatedAt: new Date()
      })
      .where(and(eq(trips.id, input.tripId), eq(trips.userId, input.userId)));

    return version;
  });
}

export function createTripRepository(db: DatabaseClient) {
  return {
    createDraft: (input: CreateTripDraftInput) => createTripDraft(db, input),
    findById: (tripId: string) => findTripById(db, tripId),
    findByIdAndUserId: (tripId: string, userId: string) => findTripByIdAndUserId(db, tripId, userId),
    listByUserId: (userId: string, options?: ListTripsOptions) => listTripsByUserId(db, userId, options),
    softDelete: (tripId: string, userId: string) => softDeleteTrip(db, tripId, userId),
    saveVersion: (input: SaveTripVersionInput) => saveTripVersionTransaction(db, input)
  };
}


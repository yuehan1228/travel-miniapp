import { and, eq, inArray } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client.js';
import { favorites } from '../../db/schema/favorites.js';

export async function setFavorite(
  db: DatabaseClient,
  userId: string,
  tripId: string,
  favorite: boolean
): Promise<boolean> {
  if (favorite) {
    await db
      .insert(favorites)
      .values({
        userId,
        tripId
      })
      .onConflictDoNothing({
        target: [favorites.userId, favorites.tripId]
      });
    return true;
  } else {
    await db
      .delete(favorites)
      .where(and(eq(favorites.userId, userId), eq(favorites.tripId, tripId)));
    return false;
  }
}

export async function isFavorite(
  db: DatabaseClient,
  userId: string,
  tripId: string
): Promise<boolean> {
  const [row] = await db
    .select({ id: favorites.id })
    .from(favorites)
    .where(and(eq(favorites.userId, userId), eq(favorites.tripId, tripId)))
    .limit(1);

  return Boolean(row);
}

export async function getUserFavoriteTripIds(
  db: DatabaseClient,
  userId: string,
  tripIds: string[]
): Promise<Set<string>> {
  if (tripIds.length === 0) return new Set();

  const rows = await db
    .select({ tripId: favorites.tripId })
    .from(favorites)
    .where(and(eq(favorites.userId, userId), inArray(favorites.tripId, tripIds)));

  return new Set(rows.map((r) => r.tripId));
}

export function createFavoriteRepository(db: DatabaseClient) {
  return {
    setFavorite: (userId: string, tripId: string, favorite: boolean) =>
      setFavorite(db, userId, tripId, favorite),
    isFavorite: (userId: string, tripId: string) => isFavorite(db, userId, tripId),
    getUserFavoriteTripIds: (userId: string, tripIds: string[]) =>
      getUserFavoriteTripIds(db, userId, tripIds)
  };
}


import type { DatabaseClient } from '../../db/client.js';
import { AppError } from '../../errors.js';
import { findTripById, findTripByIdAndUserId } from '../trips/trip.repository.js';
import { isFavorite, setFavorite } from './favorite.repository.js';

export class FavoriteService {
  constructor(private readonly db: DatabaseClient) {}

  async setFavorite(
    userId: string,
    tripId: string,
    favorite: boolean
  ): Promise<{ favorite: boolean }> {
    const trip = await findTripByIdAndUserId(this.db, tripId, userId);
    if (!trip) {
      const anyTrip = await findTripById(this.db, tripId);
      if (anyTrip) {
        throw new AppError('TRIP_FORBIDDEN', 403, 'Access denied to this trip');
      }
      throw new AppError('TRIP_NOT_FOUND', 404, 'Trip not found');
    }

    const result = await setFavorite(this.db, userId, tripId, favorite);
    return { favorite: result };
  }

  async isFavorite(userId: string, tripId: string): Promise<boolean> {
    return isFavorite(this.db, userId, tripId);
  }
}


import type {
  TripPlan,
  TripVersionDetail,
  TripVersionSummary
} from '@travel-miniapp/schemas';
import type { DatabaseClient } from '../../db/client.js';
import { AppError } from '../../errors.js';
import { findTripById, findTripByIdAndUserId } from './trip.repository.js';
import {
  createTripVersionCasTransaction,
  findTripVersionByTripIdAndVersion,
  listTripVersionsByTripId,
  type CreateTripVersionCasInput
} from './trip-version.repository.js';

export interface CreateTripVersionInput {
  tripId: string;
  expectedCurrentVersion: number;
  plan: TripPlan;
  changeType: 'initial' | 'regenerate_day' | 'replace_item' | 'adjust';
  sourceVersion?: number | null;
  promptVersion?: string;
  requestSnapshot?: Record<string, unknown>;
}

export class TripVersionService {
  constructor(private readonly db: DatabaseClient) {}

  private async assertTripAccess(userId: string, tripId: string) {
    const trip = await findTripByIdAndUserId(this.db, tripId, userId);
    if (!trip) {
      const anyTrip = await findTripById(this.db, tripId);
      if (anyTrip) {
        throw new AppError('TRIP_FORBIDDEN', 403, 'Access denied to this trip');
      }
      throw new AppError('TRIP_NOT_FOUND', 404, 'Trip not found');
    }
    return trip;
  }

  async listVersions(userId: string, tripId: string): Promise<TripVersionSummary[]> {
    await this.assertTripAccess(userId, tripId);
    const records = await listTripVersionsByTripId(this.db, tripId);

    return records.map((r) => ({
      id: r.id,
      tripId: r.tripId,
      version: r.version,
      sourceVersion: r.sourceVersion ?? null,
      changeType: r.changeType as any,
      promptVersion: r.promptVersion,
      createdAt: r.createdAt.toISOString()
    }));
  }

  async getVersion(
    userId: string,
    tripId: string,
    version: number
  ): Promise<TripVersionDetail> {
    await this.assertTripAccess(userId, tripId);
    const record = await findTripVersionByTripIdAndVersion(this.db, tripId, version);

    if (!record) {
      throw new AppError('VERSION_NOT_FOUND', 404, `Trip version ${version} not found`);
    }

    return {
      id: record.id,
      tripId: record.tripId,
      version: record.version,
      sourceVersion: record.sourceVersion ?? null,
      changeType: record.changeType as any,
      promptVersion: record.promptVersion,
      planSnapshot: record.planSnapshot as any,
      requestSnapshot: (record.requestSnapshot as any) ?? {},
      createdAt: record.createdAt.toISOString()
    };
  }

  async createVersionWithCas(
    userId: string,
    input: CreateTripVersionInput
  ): Promise<TripVersionDetail> {
    await this.assertTripAccess(userId, input.tripId);

    const casInput: CreateTripVersionCasInput = {
      ...input,
      createdBy: userId
    };

    const record = await createTripVersionCasTransaction(this.db, casInput);

    return {
      id: record.id,
      tripId: record.tripId,
      version: record.version,
      sourceVersion: record.sourceVersion ?? null,
      changeType: record.changeType as any,
      promptVersion: record.promptVersion,
      planSnapshot: record.planSnapshot as any,
      requestSnapshot: (record.requestSnapshot as any) ?? {},
      createdAt: record.createdAt.toISOString()
    };
  }
}

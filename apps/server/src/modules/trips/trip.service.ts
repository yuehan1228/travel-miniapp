import crypto from 'node:crypto';
import type {
  AdjustTripInput,
  AdjustTripResponseData,
  CreateTripInput,
  GenerateTripResponseData,
  GenerationStatus,
  ListTripsQuery,
  RefreshWeatherInput,
  RefreshWeatherResponseData,
  RegenerateDayInput,
  RegenerateDayResponseData,
  ReplaceItemInput,
  ReplaceItemResponseData,
  ShareTripResponseData,
  TripDetail,
  TripListResponseData,
  TripSummary
} from '@travel-miniapp/schemas';
import type { DatabaseClient } from '../../db/client.js';
import type { Trip } from '../../db/schema/trips.js';
import { AppError } from '../../errors.js';
import { JobRepository } from '../../worker/job.repository.js';
import {
  createTripDraft,
  findTripById,
  findTripByIdAndUserId,
  listTripsByUserId,
  softDeleteTrip,
  updateTripShareToken,
  type CreateTripDraftInput
} from './trip.repository.js';
import { findTripVersionByTripIdAndVersion } from './trip-version.repository.js';
import { mapTripDetail } from './trip-detail.mapper.js';
import { isFavorite, getUserFavoriteTripIds } from '../favorites/favorite.repository.js';
import { runRegenerateDayWorkflow } from '../../worker/regenerate-day.workflow.js';
import { runReplaceItemWorkflow } from '../../worker/replace-item.workflow.js';
import { runAdjustTripWorkflow } from '../../worker/adjust-trip.workflow.js';
import { runRefreshWeatherWorkflow } from '../../worker/refresh-weather.workflow.js';
import type { LLMProvider } from '../../providers/llm/index.js';
import type { MapProvider } from '../../providers/map/map-provider.js';
import type { RouteProvider } from '../../providers/route/route-provider.js';
import type { WeatherService } from '../weather/weather.service.js';

export function formatTripSummary(trip: Trip): TripSummary {
  return {
    id: trip.id,
    destinationName: trip.destinationName,
    destinationAdcode: trip.destinationAdcode,
    destinationCityCode: trip.destinationCityCode,
    destinationLocation: {
      latitude: trip.destinationLatitude,
      longitude: trip.destinationLongitude
    },
    startDate: typeof trip.startDate === 'string' ? trip.startDate : (trip.startDate as any).toISOString().slice(0, 10),
    endDate: typeof trip.endDate === 'string' ? trip.endDate : (trip.endDate as any).toISOString().slice(0, 10),
    peopleCount: trip.peopleCount,
    departureCity: trip.departureCity ?? null,
    budgetTotal: trip.budgetTotal ? Number(trip.budgetTotal) : null,
    preferences: (trip.preferences as any) ?? [],
    pace: trip.pace as any,
    transportPreference: trip.transportPreference as any,
    additionalRequirements: trip.additionalRequirements ?? null,
    status: trip.status as any,
    currentVersion: trip.currentVersion,
    createdAt: trip.createdAt.toISOString(),
    updatedAt: trip.updatedAt.toISOString()
  };
}

export class TripService {
  constructor(private readonly db: DatabaseClient) {}

  async createDraft(userId: string, input: CreateTripInput): Promise<TripSummary> {
    const start = new Date(input.startDate + 'T00:00:00Z');
    const end = new Date(input.endDate + 'T00:00:00Z');

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      throw new AppError('VALIDATION_ERROR', 400, 'Invalid date format');
    }

    if (input.endDate < input.startDate) {
      throw new AppError('VALIDATION_ERROR', 400, 'End date cannot be earlier than start date');
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    if (input.startDate < todayStr) {
      throw new AppError('DATE_IN_PAST', 400, 'Start date cannot be in the past');
    }

    const durationDays = Math.round((end.getTime() - start.getTime()) / (86400 * 1000)) + 1;
    if (durationDays > 10) {
      throw new AppError('TRIP_TOO_LONG', 400, 'Trip duration cannot exceed 10 days');
    }

    const trimmedDestination = input.destination.trim();
    if (!trimmedDestination) {
      throw new AppError('VALIDATION_ERROR', 400, 'Destination cannot be empty');
    }

    const draftInput: CreateTripDraftInput = {
      userId,
      destinationName: trimmedDestination,
      destinationAdcode: '000000',
      destinationCityCode: '0000',
      destinationLatitude: 0,
      destinationLongitude: 0,
      startDate: input.startDate,
      endDate: input.endDate,
      peopleCount: input.peopleCount,
      departureCity: input.departureCity?.trim() ?? null,
      budgetTotal: input.budget !== undefined ? input.budget.toFixed(2) : null,
      preferences: input.preferences,
      pace: input.pace,
      transportPreference: input.transportPreference,
      additionalRequirements: input.additionalRequirements?.trim() ?? null
    };

    const trip = await createTripDraft(this.db, draftInput);
    return formatTripSummary(trip);
  }

  async getTripDetail(userId?: string, tripId?: string, shareToken?: string): Promise<TripDetail> {
    if (!tripId) {
      throw new AppError('TRIP_NOT_FOUND', 404, 'Trip not found');
    }

    let trip: Trip | null = null;
    let isOwner = false;

    if (userId) {
      trip = await findTripByIdAndUserId(this.db, tripId, userId);
      if (trip) {
        isOwner = true;
      }
    }

    if (!trip) {
      const anyTrip = await findTripById(this.db, tripId);
      if (!anyTrip) {
        throw new AppError('TRIP_NOT_FOUND', 404, 'Trip not found');
      }

      if (shareToken && anyTrip.shareToken && anyTrip.shareToken === shareToken) {
        trip = anyTrip;
        isOwner = false;
      } else {
        throw new AppError('TRIP_FORBIDDEN', 403, 'Access denied to this trip');
      }
    }

    let currentVersionRecord = null;
    if (trip.currentVersion > 0) {
      currentVersionRecord = await findTripVersionByTripIdAndVersion(
        this.db,
        tripId,
        trip.currentVersion
      );
    }

    const detail = mapTripDetail(trip, currentVersionRecord);
    const isFav = userId ? await isFavorite(this.db, userId, tripId) : false;

    return {
      ...detail,
      isOwner,
      shareToken: isOwner ? (trip.shareToken ?? undefined) : undefined,
      additionalRequirements: isOwner ? detail.additionalRequirements : null,
      isFavorite: isFav
    };
  }

  async createShareToken(userId: string, tripId: string): Promise<ShareTripResponseData> {
    const trip = await findTripByIdAndUserId(this.db, tripId, userId);
    if (!trip) {
      const anyTrip = await findTripById(this.db, tripId);
      if (anyTrip) {
        throw new AppError('TRIP_FORBIDDEN', 403, 'Only trip owner can share trip');
      }
      throw new AppError('TRIP_NOT_FOUND', 404, 'Trip not found');
    }

    const shareToken = crypto.randomBytes(16).toString('hex');
    await updateTripShareToken(this.db, tripId, shareToken);

    const startMs = new Date(trip.startDate + 'T00:00:00Z').getTime();
    const endMs = new Date(trip.endDate + 'T00:00:00Z').getTime();
    const daysCount = Math.max(1, Math.round((endMs - startMs) / (86400 * 1000)) + 1);

    const shareTitle = `「${trip.destinationName}」${daysCount}日游旅行攻略`;
    const sharePath = `/pages/trip-detail/index?id=${encodeURIComponent(tripId)}&shareToken=${encodeURIComponent(shareToken)}`;

    return {
      shareToken,
      shareTitle,
      sharePath
    };
  }

  async revokeShareToken(userId: string, tripId: string): Promise<void> {
    const trip = await findTripByIdAndUserId(this.db, tripId, userId);
    if (!trip) {
      const anyTrip = await findTripById(this.db, tripId);
      if (anyTrip) {
        throw new AppError('TRIP_FORBIDDEN', 403, 'Only trip owner can revoke share token');
      }
      throw new AppError('TRIP_NOT_FOUND', 404, 'Trip not found');
    }

    await updateTripShareToken(this.db, tripId, null);
  }

  async listTrips(userId: string, query: ListTripsQuery = {}): Promise<TripListResponseData> {
    const limit = query.limit ?? 20;

    let cursorUpdatedAt: Date | undefined;
    let cursorId: string | undefined;

    if (query.cursor) {
      try {
        const decoded = Buffer.from(query.cursor, 'base64url').toString('utf8');
        const parsed = JSON.parse(decoded);
        if (parsed.updatedAt && parsed.id) {
          cursorUpdatedAt = new Date(parsed.updatedAt);
          cursorId = parsed.id;
        }
      } catch {
        // ignore invalid cursor
      }
    }

    const isFavFilter = query.favorite === true || (query.favorite as any) === 'true';

    const items = await listTripsByUserId(this.db, userId, {
      limit,
      cursorUpdatedAt,
      cursorId,
      favorite: isFavFilter
    });

    const tripIds = items.map((t) => t.id);
    const favoriteSet = await getUserFavoriteTripIds(this.db, userId, tripIds);

    let nextCursor: string | null = null;
    if (items.length === limit) {
      const lastItem = items[items.length - 1];
      nextCursor = Buffer.from(
        JSON.stringify({
          updatedAt: lastItem.updatedAt.toISOString(),
          id: lastItem.id
        })
      ).toString('base64url');
    }

    return {
      items: items.map((t) => ({
        ...formatTripSummary(t),
        isFavorite: favoriteSet.has(t.id)
      })),
      nextCursor
    };
  }

  async deleteTrip(userId: string, tripId: string): Promise<void> {
    const trip = await findTripByIdAndUserId(this.db, tripId, userId);
    if (!trip) {
      const anyTrip = await findTripById(this.db, tripId);
      if (anyTrip) {
        throw new AppError('TRIP_FORBIDDEN', 403, 'Access denied to this trip');
      }
      throw new AppError('TRIP_NOT_FOUND', 404, 'Trip not found');
    }

    if (trip.status === 'generating') {
      throw new AppError('TRIP_BUSY', 409, 'Cannot delete trip while generating');
    }

    await softDeleteTrip(this.db, tripId, userId);
  }

  async createGenerationJob(
    userId: string,
    tripId: string,
    jobRepo = new JobRepository(this.db)
  ): Promise<GenerateTripResponseData> {
    const trip = await findTripByIdAndUserId(this.db, tripId, userId);
    if (!trip) {
      const anyTrip = await findTripById(this.db, tripId);
      if (anyTrip) {
        throw new AppError('TRIP_FORBIDDEN', 403, 'Access denied to this trip');
      }
      throw new AppError('TRIP_NOT_FOUND', 404, 'Trip not found');
    }

    const job = await jobRepo.createJob({
      tripId,
      requestedBy: userId,
      jobType: 'generate'
    });

    return {
      jobId: job.id,
      status: job.status as any
    };
  }

  async getGenerationStatus(
    userId: string,
    tripId: string,
    jobRepo = new JobRepository(this.db)
  ): Promise<GenerationStatus> {
    const trip = await findTripByIdAndUserId(this.db, tripId, userId);
    if (!trip) {
      const anyTrip = await findTripById(this.db, tripId);
      if (anyTrip) {
        throw new AppError('TRIP_FORBIDDEN', 403, 'Access denied to this trip');
      }
      throw new AppError('TRIP_NOT_FOUND', 404, 'Trip not found');
    }

    const job = await jobRepo.getLatestJobByTripId(tripId);
    if (!job) {
      throw new AppError('GENERATION_JOB_NOT_FOUND', 404, 'No generation job found for this trip');
    }

    const retryable = job.status === 'failed' && (
      job.errorCode === 'PROVIDER_ERROR' ||
      job.errorCode === 'RATE_LIMIT_EXCEEDED' ||
      job.errorCode === 'TIMEOUT' ||
      job.errorCode === 'AI_TIMEOUT' ||
      job.errorCode === 'WORKFLOW_FAILED' ||
      (job.attempts !== undefined && job.attempts < 2)
    );

    return {
      jobId: job.id,
      tripId: job.tripId,
      status: job.status as any,
      stage: job.stage as any,
      progress: job.progress,
      retryable,
      errorCode: job.errorCode ?? null,
      errorMessage: job.errorMessage ?? null,
      createdAt: job.createdAt.toISOString(),
      updatedAt: job.updatedAt.toISOString()
    };
  }

  async regenerateDay(
    userId: string,
    tripId: string,
    input: RegenerateDayInput,
    dependencies: {
      llmProvider: LLMProvider;
      mapProvider: MapProvider;
      weatherService?: WeatherService;
      routeProvider?: RouteProvider;
    }
  ): Promise<RegenerateDayResponseData> {
    return runRegenerateDayWorkflow(
      {
        tripId,
        dayIndex: input.dayIndex,
        expectedCurrentVersion: input.expectedCurrentVersion,
        additionalRequirements: input.additionalRequirements,
        userId
      },
      {
        db: this.db,
        llmProvider: dependencies.llmProvider,
        mapProvider: dependencies.mapProvider,
        weatherService: dependencies.weatherService,
        routeProvider: dependencies.routeProvider
      }
    );
  }

  async replaceItem(
    userId: string,
    tripId: string,
    input: ReplaceItemInput,
    dependencies: {
      llmProvider: LLMProvider;
      mapProvider: MapProvider;
      weatherService?: WeatherService;
      routeProvider?: RouteProvider;
    }
  ): Promise<ReplaceItemResponseData> {
    return runReplaceItemWorkflow(
      {
        tripId,
        dayIndex: input.dayIndex,
        itemClientId: input.itemClientId,
        expectedCurrentVersion: input.expectedCurrentVersion,
        preferenceOrRequirement: input.preferenceOrRequirement,
        userId
      },
      {
        db: this.db,
        llmProvider: dependencies.llmProvider,
        mapProvider: dependencies.mapProvider,
        weatherService: dependencies.weatherService,
        routeProvider: dependencies.routeProvider
      }
    );
  }

  async adjustTrip(
    userId: string,
    tripId: string,
    input: AdjustTripInput,
    dependencies: {
      llmProvider: LLMProvider;
      mapProvider: MapProvider;
      weatherService?: WeatherService;
      routeProvider?: RouteProvider;
    }
  ): Promise<AdjustTripResponseData> {
    return runAdjustTripWorkflow(
      {
        tripId,
        instruction: input.instruction,
        expectedCurrentVersion: input.expectedCurrentVersion,
        targetDayIndex: input.targetDayIndex,
        userId
      },
      {
        db: this.db,
        llmProvider: dependencies.llmProvider,
        mapProvider: dependencies.mapProvider,
        weatherService: dependencies.weatherService,
        routeProvider: dependencies.routeProvider
      }
    );
  }

  async refreshWeather(
    userId: string,
    tripId: string,
    input: RefreshWeatherInput,
    dependencies: {
      weatherService: WeatherService;
    }
  ): Promise<RefreshWeatherResponseData> {
    return runRefreshWeatherWorkflow(
      {
        tripId,
        expectedCurrentVersion: input.expectedCurrentVersion,
        userId
      },
      {
        db: this.db,
        weatherService: dependencies.weatherService
      }
    );
  }
}



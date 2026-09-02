import type {
  AdjustTripInput,
  AdjustTripResponseData,
  CreateTripInput,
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
import { ApiError, request } from './api.ts';
import { formatUserErrorMessage } from './error-message.ts';

export function formatApiError(err: unknown): string {
  return formatUserErrorMessage(err);
}

export async function createTripDraft(input: CreateTripInput): Promise<TripSummary> {
  return request<TripSummary>({
    url: '/trips',
    method: 'POST',
    data: input
  });
}

export async function getTripDetail(tripId: string, shareToken?: string): Promise<TripDetail> {
  const qs = shareToken ? `?shareToken=${encodeURIComponent(shareToken)}` : '';
  const trip = await request<TripDetail>({
    url: `/trips/${encodeURIComponent(tripId)}${qs}`,
    method: 'GET'
  });

  const needsWeatherRefresh =
    trip.status === 'ready' &&
    trip.isOwner !== false &&
    typeof trip.currentVersion === 'number' &&
    trip.currentVersion > 0 &&
    Boolean(trip.planSnapshot?.weather?.some((weather) => weather.weatherType !== 'forecast'));

  if (!needsWeatherRefresh) return trip;

  try {
    const refreshed = await refreshTripWeather(trip.id, {
      expectedCurrentVersion: trip.currentVersion
    });
    return {
      ...trip,
      currentVersion: refreshed.version,
      planSnapshot: refreshed.planSnapshot
    };
  } catch {
    return trip;
  }
}

export interface ListTripsParams {
  cursor?: string;
  limit?: number;
  favorite?: boolean;
}

export async function listUserTrips(params?: ListTripsParams): Promise<TripListResponseData> {
  const queryParams: Record<string, string> = {};
  if (params?.cursor) queryParams.cursor = params.cursor;
  if (params?.limit) queryParams.limit = String(params.limit);
  if (params?.favorite !== undefined) queryParams.favorite = String(params.favorite);

  const qs = new URLSearchParams(queryParams).toString();
  const url = qs ? `/trips?${qs}` : '/trips';

  return request<TripListResponseData>({
    url,
    method: 'GET'
  });
}

export async function toggleFavorite(tripId: string, favorite: boolean): Promise<{ favorite: boolean }> {
  return request<{ favorite: boolean }>({
    url: `/trips/${encodeURIComponent(tripId)}/favorite`,
    method: 'POST',
    data: { favorite }
  });
}

export async function deleteTrip(tripId: string): Promise<void> {
  return request<void>({
    url: `/trips/${encodeURIComponent(tripId)}`,
    method: 'DELETE'
  });
}

export async function createShareToken(tripId: string): Promise<ShareTripResponseData> {
  return request<ShareTripResponseData>({
    url: `/trips/${encodeURIComponent(tripId)}/share`,
    method: 'POST'
  });
}

export async function revokeShareToken(tripId: string): Promise<void> {
  return request<void>({
    url: `/trips/${encodeURIComponent(tripId)}/share`,
    method: 'DELETE'
  });
}

export async function regenerateDay(
  tripId: string,
  input: RegenerateDayInput
): Promise<RegenerateDayResponseData> {
  return request<RegenerateDayResponseData>({
    url: `/trips/${encodeURIComponent(tripId)}/regenerate-day`,
    method: 'POST',
    data: input
  });
}

export async function replaceTripItem(
  tripId: string,
  input: ReplaceItemInput
): Promise<ReplaceItemResponseData> {
  return request<ReplaceItemResponseData>({
    url: `/trips/${encodeURIComponent(tripId)}/replace-item`,
    method: 'POST',
    data: input
  });
}

export async function adjustTrip(
  tripId: string,
  input: AdjustTripInput
): Promise<AdjustTripResponseData> {
  return request<AdjustTripResponseData>({
    url: `/trips/${encodeURIComponent(tripId)}/adjust`,
    method: 'POST',
    data: input
  });
}

export async function refreshTripWeather(
  tripId: string,
  input?: RefreshWeatherInput
): Promise<RefreshWeatherResponseData> {
  return request<RefreshWeatherResponseData>({
    url: `/trips/${encodeURIComponent(tripId)}/refresh-weather`,
    method: 'POST',
    data: input ?? {}
  });
}

/**
 * 合并分页攻略列表并去重，保持已有顺序
 */
export function mergeTripItems(existing: TripSummary[], incoming: TripSummary[]): TripSummary[] {
  const seen = new Set(existing.map((t) => t.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

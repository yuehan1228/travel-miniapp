import type {
  CreateTripInput,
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

export async function getTripDetail(tripId: string): Promise<TripDetail> {
  return request<TripDetail>({
    url: `/trips/${encodeURIComponent(tripId)}`,
    method: 'GET'
  });
}

export interface ListTripsParams {
  cursor?: string;
  limit?: number;
}

export async function listUserTrips(params?: ListTripsParams): Promise<TripListResponseData> {
  const queryParams: Record<string, string> = {};
  if (params?.cursor) queryParams.cursor = params.cursor;
  if (params?.limit) queryParams.limit = String(params.limit);

  const qs = new URLSearchParams(queryParams).toString();
  const url = qs ? `/trips?${qs}` : '/trips';

  return request<TripListResponseData>({
    url,
    method: 'GET'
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

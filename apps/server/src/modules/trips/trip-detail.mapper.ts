import type { TripDetail, TripPlan, TripSummary } from '@travel-miniapp/schemas';
import type { Trip, TripVersion } from '../../db/schema/trips.js';
import { formatTripSummary } from './trip.service.js';

/**
 * 将 Trip 表记录与 TripVersion 事实快照映射为标准 TripDetail DTO
 */
export function mapTripDetail(trip: Trip, version?: TripVersion | null): TripDetail {
  const summary: TripSummary = formatTripSummary(trip);

  let planSnapshot: TripPlan | null = null;
  if (version && version.planSnapshot) {
    planSnapshot = (typeof version.planSnapshot === 'string'
      ? JSON.parse(version.planSnapshot)
      : version.planSnapshot) as TripPlan;
  }

  return {
    ...summary,
    planSnapshot
  };
}


import type { GeoPoint } from '@travel-miniapp/schemas';
import { AppError } from '../../errors.js';
import { EARTH_RADIUS_METERS } from './route.config.js';

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function validateGeoPoint(point: GeoPoint, paramName = 'coordinate'): void {
  if (!point || typeof point !== 'object') {
    throw new AppError('VALIDATION_ERROR', 400, `Invalid ${paramName}: point must be an object`);
  }

  const { latitude, longitude } = point;

  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    isNaN(latitude) ||
    isNaN(longitude)
  ) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `Invalid ${paramName}: latitude and longitude must be valid numbers`
    );
  }

  if (latitude < -90 || latitude > 90) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `Invalid ${paramName} latitude: ${latitude}, must be between -90 and 90`
    );
  }

  if (longitude < -180 || longitude > 180) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `Invalid ${paramName} longitude: ${longitude}, must be between -180 and 180`
    );
  }
}

/**
 * 使用标准 Haversine 公式计算两点间的球面大圆距离（单位：米）
 */
export function calculateHaversineDistance(
  p1: GeoPoint,
  p2: GeoPoint
): number {
  validateGeoPoint(p1, 'origin');
  validateGeoPoint(p2, 'destination');

  if (p1.latitude === p2.latitude && p1.longitude === p2.longitude) {
    return 0;
  }

  const phi1 = toRadians(p1.latitude);
  const phi2 = toRadians(p2.latitude);
  const deltaPhi = toRadians(p2.latitude - p1.latitude);
  const deltaLambda = toRadians(p2.longitude - p1.longitude);

  const sinHalfDeltaPhi = Math.sin(deltaPhi / 2);
  const sinHalfDeltaLambda = Math.sin(deltaLambda / 2);

  const a =
    sinHalfDeltaPhi * sinHalfDeltaPhi +
    Math.cos(phi1) * Math.cos(phi2) * sinHalfDeltaLambda * sinHalfDeltaLambda;

  // 截断浮点精度误差以保证在 [0, 1] 范围内
  const clampedA = Math.max(0, Math.min(1, a));
  const c = 2 * Math.atan2(Math.sqrt(clampedA), Math.sqrt(1 - clampedA));

  return Math.round(EARTH_RADIUS_METERS * c);
}

/**
 * 计算多个坐标点的地理几何中心点 (Centroid)
 */
export function calculateCentroid(points: GeoPoint[]): GeoPoint {
  if (!points || points.length === 0) {
    throw new AppError('VALIDATION_ERROR', 400, 'Cannot calculate centroid of empty points list');
  }

  for (const p of points) {
    validateGeoPoint(p);
  }

  if (points.length === 1) {
    return { ...points[0] };
  }

  // 使用三维笛卡尔坐标平均以准确处理跨经度和极点场景
  let x = 0;
  let y = 0;
  let z = 0;

  for (const p of points) {
    const latRad = toRadians(p.latitude);
    const lonRad = toRadians(p.longitude);

    x += Math.cos(latRad) * Math.cos(lonRad);
    y += Math.cos(latRad) * Math.sin(lonRad);
    z += Math.sin(latRad);
  }

  const total = points.length;
  x /= total;
  y /= total;
  z /= total;

  const centralLon = Math.atan2(y, x);
  const centralHyp = Math.sqrt(x * x + y * y);
  const centralLat = Math.atan2(z, centralHyp);

  return {
    latitude: Number(((centralLat * 180) / Math.PI).toFixed(6)),
    longitude: Number(((centralLon * 180) / Math.PI).toFixed(6))
  };
}

/**
 * 在候选坐标列表中查找距离起点最近的一个点
 */
export function findNearestPoint<T extends { location?: GeoPoint | null }>(
  origin: GeoPoint,
  candidates: T[]
): { item: T; distanceMeters: number; index: number } | null {
  if (!candidates || candidates.length === 0) {
    return null;
  }

  validateGeoPoint(origin, 'origin');

  let nearestItem: T | null = null;
  let minDistance = Infinity;
  let nearestIndex = -1;

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (!candidate.location) continue;

    const dist = calculateHaversineDistance(origin, candidate.location);
    if (dist < minDistance) {
      minDistance = dist;
      nearestItem = candidate;
      nearestIndex = i;
    }
  }

  if (!nearestItem) {
    return null;
  }

  return {
    item: nearestItem,
    distanceMeters: minDistance,
    index: nearestIndex
  };
}


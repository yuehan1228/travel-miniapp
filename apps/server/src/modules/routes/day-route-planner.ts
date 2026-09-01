import type { GeoPoint } from '@travel-miniapp/schemas';
import { calculateHaversineDistance } from './haversine.js';

export interface PlanDayRouteInput<T extends { location?: GeoPoint | null }> {
  items: T[];
  startLocation?: GeoPoint | null;
}

export function planDayRouteOrder<T extends { location?: GeoPoint | null }>(
  input: PlanDayRouteInput<T>
): T[] {
  const { items, startLocation } = input;
  if (items.length <= 2) {
    return [...items];
  }

  const remaining = [...items];
  const ordered: T[] = [];

  let currentLoc: GeoPoint = startLocation && !isNaN(startLocation.latitude)
    ? startLocation
    : (remaining[0].location ?? { latitude: 0, longitude: 0 });

  if (!startLocation && remaining.length > 0) {
    const first = remaining.shift()!;
    ordered.push(first);
    if (first.location) {
      currentLoc = first.location;
    }
  }

  while (remaining.length > 0) {
    let nearestIdx = 0;
    let minDistance = Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const loc = remaining[i].location;
      if (!loc) {
        nearestIdx = i;
        break;
      }
      const dist = calculateHaversineDistance(currentLoc, loc);
      if (dist < minDistance) {
        minDistance = dist;
        nearestIdx = i;
      }
    }

    const [next] = remaining.splice(nearestIdx, 1);
    ordered.push(next);
    if (next.location) {
      currentLoc = next.location;
    }
  }

  let improved = true;
  let iterations = 0;
  while (improved && iterations < 10 && ordered.length >= 4) {
    improved = false;
    iterations++;

    for (let i = 0; i < ordered.length - 2; i++) {
      for (let j = i + 2; j < ordered.length; j++) {
        const p1 = ordered[i].location;
        const p2 = ordered[i + 1].location;
        const p3 = ordered[j].location;
        const p4 = j + 1 < ordered.length ? ordered[j + 1].location : null;

        if (p1 && p2 && p3) {
          const currentDist = calculateHaversineDistance(p1, p2) + (p4 ? calculateHaversineDistance(p3, p4) : 0);
          const newDist = calculateHaversineDistance(p1, p3) + (p4 ? calculateHaversineDistance(p2, p4) : 0);

          if (newDist + 50 < currentDist) {
            const segment = ordered.slice(i + 1, j + 1).reverse();
            ordered.splice(i + 1, segment.length, ...segment);
            improved = true;
          }
        }
      }
    }
  }

  return ordered;
}


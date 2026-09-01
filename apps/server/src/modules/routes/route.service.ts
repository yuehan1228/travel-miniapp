import type { GeoPoint, RouteLeg, TransportPreference } from '@travel-miniapp/schemas';
import type { RouteProvider } from '../../providers/route/route-provider.js';
import { calculateHaversineDistance } from './haversine.js';

export class RouteService {
  constructor(private readonly routeProvider?: RouteProvider) {}

  async calculateAdjacentRouteLegs(
    points: { location: GeoPoint; id?: string }[],
    mode: TransportPreference = 'public_transit',
    cityCode = '0000'
  ): Promise<Map<string, RouteLeg>> {
    const legs = new Map<string, RouteLeg>();
    if (points.length < 2) {
      return legs;
    }

    for (let i = 0; i < points.length - 1; i++) {
      const from = points[i];
      const to = points[i + 1];
      const key = `${from.id || i}->${to.id || i + 1}`;

      if (this.routeProvider) {
        try {
          const leg = await this.routeProvider.getRoute({
            origin: from.location,
            destination: to.location,
            mode,
            cityCode
          });
          legs.set(key, leg);
          continue;
        } catch {
          // Fallback to estimation on error
        }
      }

      const distanceMeters = Math.round(calculateHaversineDistance(from.location, to.location));
      legs.set(key, {
        mode,
        durationMinutes: null,
        distanceMeters,
        source: 'estimated_distance_only'
      });
    }

    return legs;
  }
}


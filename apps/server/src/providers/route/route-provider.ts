import type { GeoPoint, RouteInput, RouteLeg, TransportMode } from '@travel-miniapp/schemas';

export * from './route-mode.js';
export * from './amap-route.provider.js';

export interface RouteProvider {
  getRoute(input: RouteInput): Promise<RouteLeg>;
}

export class StubRouteProvider implements RouteProvider {
  constructor(
    private readonly defaultLeg?: RouteLeg,
    private readonly shouldFallbackToEstimate = false
  ) {}

  async getRoute(input: RouteInput): Promise<RouteLeg> {
    if (this.defaultLeg) {
      return this.defaultLeg;
    }

    if (this.shouldFallbackToEstimate) {
      return {
        mode: input.mode,
        durationMinutes: null,
        distanceMeters: 5000,
        source: 'estimated_distance_only'
      };
    }

    // Default stub route response
    let durationMinutes = 15;
    let distanceMeters = 3000;

    switch (input.mode) {
      case 'walk_transit':
        durationMinutes = 40;
        distanceMeters = 2800;
        break;
      case 'public_transit':
        durationMinutes = 25;
        distanceMeters = 4000;
        break;
      case 'taxi':
      case 'driving':
        durationMinutes = 12;
        distanceMeters = 3500;
        break;
    }

    return {
      mode: input.mode,
      durationMinutes,
      distanceMeters,
      source: 'route_provider'
    };
  }
}


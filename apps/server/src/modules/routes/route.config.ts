import type { TravelPace } from '@travel-miniapp/schemas';

export const EARTH_RADIUS_METERS = 6371000;

export interface PaceCapacityConfig {
  minAttractionsPerDay: number;
  maxAttractionsPerDay: number;
  maxTotalItemsPerDay: number;
}

export const PACE_CAPACITY_CONFIG: Record<TravelPace, PaceCapacityConfig> = {
  relaxed: {
    minAttractionsPerDay: 2,
    maxAttractionsPerDay: 3,
    maxTotalItemsPerDay: 4
  },
  normal: {
    minAttractionsPerDay: 3,
    maxAttractionsPerDay: 4,
    maxTotalItemsPerDay: 5
  },
  intensive: {
    minAttractionsPerDay: 4,
    maxAttractionsPerDay: 6,
    maxTotalItemsPerDay: 7
  }
};

export const ROUTE_CONFIG = {
  /**
   * 每日同组聚类推荐的最大直径（米），超过此距离提示或尽量分日
   */
  maxDayClusterRadiusMeters: 40_000,
  /**
   * 锚点选择时的最小分散距离（米），若候选充足优先选相距 > 2km 的点作为不同天的锚点
   */
  minAnchorSeparationMeters: 2_000,
  /**
   * 极端跨城/离群点距离上限（米），超过 150km 视为明显跨城超远点
   */
  maxOutlierDistanceMeters: 150_000
} as const;


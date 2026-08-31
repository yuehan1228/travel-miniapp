import type { GeoPoint, TravelPace } from '@travel-miniapp/schemas';
import type { ScoredPoiCandidate } from '../pois/candidate-score.js';
import { calculateCentroid, calculateHaversineDistance } from './haversine.js';
import { PACE_CAPACITY_CONFIG, ROUTE_CONFIG } from './route.config.js';
import { AppError } from '../../errors.js';

export interface DayGroupInput {
  daysCount: number;
  pace?: TravelPace;
  scoredPois: ScoredPoiCandidate[];
  preferredAccommodationLocation?: GeoPoint | null;
}

export interface DayGroup {
  dayIndex: number;
  anchorPoi: ScoredPoiCandidate | null;
  pois: ScoredPoiCandidate[];
  centroid: GeoPoint;
  totalItems: number;
}

export interface DayGroupingResult {
  days: DayGroup[];
  unassignedPois: ScoredPoiCandidate[];
}

/**
 * 比较两个候选 POI 的优先级（总分降序 -> 口碑评分降序 -> providerPoiId 字典序）
 */
function compareCandidates(a: ScoredPoiCandidate, b: ScoredPoiCandidate): number {
  if (b.totalScore !== a.totalScore) {
    return b.totalScore - a.totalScore;
  }
  const ratingA = a.poi.rating ?? 3.8;
  const ratingB = b.poi.rating ?? 3.8;
  if (ratingB !== ratingA) {
    return ratingB - ratingA;
  }
  return (a.poi.providerPoiId || '').localeCompare(b.poi.providerPoiId || '');
}

/**
 * 将候选 POI 按地理临近度与每日容量限制进行分日聚类
 */
export function groupPoisByDay(input: DayGroupInput): DayGroupingResult {
  const { daysCount, pace = 'normal', scoredPois } = input;

  if (daysCount < 1 || daysCount > 10 || !Number.isInteger(daysCount)) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      `daysCount must be an integer between 1 and 10, received: ${daysCount}`
    );
  }

  // 1. 过滤具备合法坐标的候选，并进行稳定排序
  const validCandidates = scoredPois
    .filter((c) => c.poi && c.poi.location && !isNaN(c.poi.location.latitude) && !isNaN(c.poi.location.longitude))
    .slice();

  validCandidates.sort(compareCandidates);

  const capacityConfig = PACE_CAPACITY_CONFIG[pace] || PACE_CAPACITY_CONFIG.normal;
  const maxPerDay = capacityConfig.maxAttractionsPerDay;

  // 2. 初始化每天的分组
  const days: DayGroup[] = [];
  for (let i = 0; i < daysCount; i++) {
    days.push({
      dayIndex: i,
      anchorPoi: null,
      pois: [],
      centroid: input.preferredAccommodationLocation ?? { latitude: 0, longitude: 0 },
      totalItems: 0
    });
  }

  if (validCandidates.length === 0) {
    return {
      days,
      unassignedPois: []
    };
  }

  const assignedPoiIds = new Set<string>();
  const anchorPois: ScoredPoiCandidate[] = [];

  // 3. 选择每“天”的核心地理锚点（兼顾高评分与空间分散度）
  for (let d = 0; d < daysCount; d++) {
    if (assignedPoiIds.size >= validCandidates.length) {
      break;
    }

    let selectedCandidate: ScoredPoiCandidate | null = null;

    if (anchorPois.length === 0) {
      // 第一个锚点选择全量候选中的最高分点
      selectedCandidate = validCandidates[0];
    } else {
      // 后续锚点：在未选候选池中寻找兼顾高分与与已有锚点距离分散的点
      let bestAnchorScore = -Infinity;

      for (const candidate of validCandidates) {
        if (assignedPoiIds.has(candidate.poi.providerPoiId)) {
          continue;
        }

        // 计算到已选锚点的最小距离
        let minDistanceToAnchors = Infinity;
        for (const existingAnchor of anchorPois) {
          const dist = calculateHaversineDistance(candidate.poi.location, existingAnchor.poi.location);
          if (dist < minDistanceToAnchors) {
            minDistanceToAnchors = dist;
          }
        }

        // 空间分散评分（距离 > 2km 开始加分，上限 20km 归一化为 20 分）
        const dispersionBonus = Math.min(20, (minDistanceToAnchors / ROUTE_CONFIG.maxDayClusterRadiusMeters) * 20);
        const combinedScore = candidate.totalScore * 0.8 + dispersionBonus;

        if (combinedScore > bestAnchorScore) {
          bestAnchorScore = combinedScore;
          selectedCandidate = candidate;
        } else if (Math.abs(combinedScore - bestAnchorScore) < 1e-5 && selectedCandidate) {
          // 确定性 tie-breaker
          if (candidate.poi.providerPoiId.localeCompare(selectedCandidate.poi.providerPoiId) < 0) {
            selectedCandidate = candidate;
          }
        }
      }
    }

    if (selectedCandidate) {
      anchorPois.push(selectedCandidate);
      assignedPoiIds.add(selectedCandidate.poi.providerPoiId);

      days[d].anchorPoi = selectedCandidate;
      days[d].pois.push(selectedCandidate);
      days[d].centroid = { ...selectedCandidate.poi.location };
      days[d].totalItems = 1;
    }
  }

  // 4. 将剩余未分配的候选 POI 贪心分配给距离当前中心最近且未满额的天
  const remainingCandidates = validCandidates.filter(
    (c) => !assignedPoiIds.has(c.poi.providerPoiId)
  );

  const unassignedPois: ScoredPoiCandidate[] = [];

  for (const candidate of remainingCandidates) {
    let bestDayIndex = -1;
    let minDistance = Infinity;

    for (let d = 0; d < days.length; d++) {
      const group = days[d];
      if (group.pois.length >= maxPerDay) {
        continue;
      }

      // 计算与该天当前重心（Centroid）的距离
      const dist = calculateHaversineDistance(candidate.poi.location, group.centroid);

      if (dist < minDistance) {
        minDistance = dist;
        bestDayIndex = d;
      }
    }

    if (bestDayIndex !== -1) {
      const targetGroup = days[bestDayIndex];
      targetGroup.pois.push(candidate);
      assignedPoiIds.add(candidate.poi.providerPoiId);

      // 增量更新该天的重心 Centroid
      const points = targetGroup.pois.map((p) => p.poi.location);
      targetGroup.centroid = calculateCentroid(points);
      targetGroup.totalItems = targetGroup.pois.length;
    } else {
      // 所有天数均已达到最大容量上限
      unassignedPois.push(candidate);
    }
  }

  // 5. 对每日内部的 POI 进行确定性排序（锚点优先，其余按与锚点距离由近及远排序）
  for (const group of days) {
    if (group.pois.length <= 1) continue;

    const anchor = group.anchorPoi || group.pois[0];
    const nonAnchorPois = group.pois.filter((p) => p.poi.providerPoiId !== anchor.poi.providerPoiId);

    nonAnchorPois.sort((a, b) => {
      const distA = calculateHaversineDistance(anchor.poi.location, a.poi.location);
      const distB = calculateHaversineDistance(anchor.poi.location, b.poi.location);
      if (distA !== distB) {
        return distA - distB;
      }
      return a.poi.providerPoiId.localeCompare(b.poi.providerPoiId);
    });

    group.pois = [anchor, ...nonAnchorPois];
    group.totalItems = group.pois.length;
    group.centroid = calculateCentroid(group.pois.map((p) => p.poi.location));
  }

  return {
    days,
    unassignedPois
  };
}


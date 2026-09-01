import type { AccommodationSuggestion, Destination, GeoPoint, Poi } from '@travel-miniapp/schemas';

export interface AccommodationAreaOptions {
  destination: Destination;
  topAttractions?: Poi[];
  budgetTotal?: number;
  peopleCount?: number;
  daysCount?: number;
  preferredPace?: string;
}

export function generateAccommodationSuggestions(
  options: AccommodationAreaOptions
): AccommodationSuggestion[] {
  const { destination, topAttractions = [], budgetTotal, peopleCount = 1, daysCount = 1 } = options;

  let inferredTier: 'economy' | 'comfort' | 'luxury' | 'unspecified' = 'comfort';
  if (budgetTotal && budgetTotal > 0 && peopleCount > 0 && daysCount > 0) {
    const dailyPerPerson = budgetTotal / (peopleCount * daysCount);
    if (dailyPerPerson < 300) {
      inferredTier = 'economy';
    } else if (dailyPerPerson >= 1000) {
      inferredTier = 'luxury';
    } else {
      inferredTier = 'comfort';
    }
  }

  const suggestions: AccommodationSuggestion[] = [];

  // 1. Center / Commercial Area Suggestion
  suggestions.push({
    areaName: `${destination.name}市中心/核心商业区`,
    anchorPoi: destination.name,
    location: destination.location,
    targetCrowd: '追求出行便利、购物就餐集中的旅客',
    transportNote: '地铁与多条公交线路交汇，打车便捷',
    budgetTier: inferredTier,
    recommendedReason: '地处核心交通枢纽，餐饮购物生活配套齐全，往返各主要景点耗时短'
  });

  // 2. Scenic Area Anchor Suggestion (if top attractions exist)
  if (topAttractions.length > 0) {
    const primaryAnchor = topAttractions[0];
    suggestions.push({
      areaName: `${primaryAnchor.name}周边风景区`,
      anchorPoi: primaryAnchor.name,
      location: primaryAnchor.location,
      targetCrowd: '喜欢清幽环境、早起游览核心景区的旅客',
      transportNote: '临近景区主入口，步行即可到达景点',
      budgetTier: inferredTier,
      recommendedReason: `步行可达${primaryAnchor.name}，适合深度沉浸游览，节省早晚通勤时间`
    });
  }

  // 3. Transit Hub Suggestion
  suggestions.push({
    areaName: `${destination.name}主要高铁站/机场周边`,
    targetCrowd: '行程紧凑、早出晚归或中转旅客',
    transportNote: '直通高铁/机场快线，换乘无需长途奔波',
    budgetTier: inferredTier === 'luxury' ? 'comfort' : 'economy',
    recommendedReason: '方便抵达与返程当天的行李寄存与赶车，性价比与便利度兼顾'
  });

  return suggestions;
}

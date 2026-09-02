import type {
  AccommodationSuggestion,
  BudgetCategoryItem,
  BudgetSummary,
  DataNotice,
  Destination,
  Poi,
  RouteLeg,
  TransportMode,
  TripDay,
  TripItem,
  TripPlan,
  WeatherInfo
} from '@travel-miniapp/schemas';
import { calculateHaversineDistance } from '../routes/haversine.js';

export interface FactHydrationInput {
  rawPlan: TripPlan;
  destination: Destination;
  startDate: string;
  endDate: string;
  peopleCount: number;
  weatherList?: WeatherInfo[];
  candidatePois?: Poi[];
  accommodationSuggestions?: AccommodationSuggestion[];
  routeLegs?: Map<string, RouteLeg> | Record<string, RouteLeg>;
  transportMode?: TransportMode;
}

export interface FactHydrationResult {
  plan: TripPlan;
  unknownPoiIds: string[];
}

function computeDateForDay(startDate: string, offsetDays: number): string {
  const date = new Date(`${startDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function findRouteLeg(
  routeLegs: Map<string, RouteLeg> | Record<string, RouteLeg> | undefined,
  originPoiId?: string | null,
  destPoiId?: string | null
): RouteLeg | undefined {
  if (!routeLegs || !originPoiId || !destPoiId) return undefined;
  const key = `${originPoiId}->${destPoiId}`;
  if (routeLegs instanceof Map) {
    return routeLegs.get(key);
  }
  return routeLegs[key];
}

/**
 * 将模型生成的原始 TripPlan 与真实事实数据源（POI、天气、路线、表单）进行确定性回填与校验
 */
export function hydrateTripPlanFacts(input: FactHydrationInput): FactHydrationResult {
  const {
    rawPlan,
    destination,
    startDate,
    endDate,
    peopleCount,
    weatherList = [],
    candidatePois = [],
    accommodationSuggestions = [],
    routeLegs,
    transportMode = 'public_transit'
  } = input;

  const poiMap = new Map<string, Poi>();
  for (const poi of candidatePois) {
    if (poi && poi.providerPoiId) {
      poiMap.set(poi.providerPoiId, poi);
    }
  }

  const unknownPoiIds: string[] = [];

  // 1. 回填日程与行程项
  const hydratedDays: TripDay[] = (rawPlan.days || []).map((day, dIdx) => {
    const dayIndex = day.dayIndex ?? dIdx + 1;
    const expectedDate = computeDateForDay(startDate, dayIndex - 1);

    const items: TripItem[] = (day.items || []).map((item, idx) => {
      const clientId = item.clientId || `item-d${dayIndex}-${idx + 1}`;
      let name = item.name;
      let address = item.address;
      let location = item.location;
      let businessHoursStatus = item.businessHoursStatus || 'unknown';
      let costBasis = item.costBasis || 'model_estimate';
      let estimatedCostCny =
        typeof item.estimatedCostCny === 'number' && item.estimatedCostCny >= 0
          ? item.estimatedCostCny
          : 0;

      // 如果模型未给出估价或为 0，且属于餐饮或游玩项，填充合理的智能估算
      if (estimatedCostCny === 0) {
        if (item.type === 'food') {
          estimatedCostCny = 60;
          costBasis = 'model_estimate';
        } else if (item.type === 'attraction') {
          const nameTagText = `${item.name} ${(item.tips || []).join(' ')} ${item.description || ''}`;
          if (
            nameTagText.includes('门票') ||
            nameTagText.includes('景区') ||
            nameTagText.includes('馆') ||
            nameTagText.includes('塔') ||
            nameTagText.includes('寺') ||
            nameTagText.includes('遗址')
          ) {
            if (nameTagText.includes('免费') || nameTagText.includes('开放式公园') || nameTagText.includes('广场')) {
              estimatedCostCny = 0;
            } else {
              estimatedCostCny = 50;
            }
            costBasis = 'model_estimate';
          }
        }
      }

      if (item.poiId) {
        const factualPoi = poiMap.get(item.poiId);
        if (factualPoi) {
          // 事实回填：不可篡改名称、地址、坐标
          name = factualPoi.name;
          address = factualPoi.address;
          location = factualPoi.location;
          businessHoursStatus = factualPoi.businessHours ? 'verified' : 'unknown';
          costBasis = estimatedCostCny > 0 ? 'model_estimate' : 'unknown';
        } else {
          // 未知 POI ID
          unknownPoiIds.push(item.poiId);
          businessHoursStatus = 'unknown';
          costBasis = 'unknown';
        }
      }

      return {
        clientId,
        type: item.type,
        poiId: item.poiId,
        name,
        startTime: item.startTime,
        endTime: item.endTime,
        description: item.description || '',
        recommendationReason: item.recommendationReason || '',
        address,
        location,
        estimatedCostCny,
        costBasis,
        businessHoursStatus,
        tips: item.tips || []
      };
    });

    // 路线回填与修正
    for (let i = 0; i < items.length; i++) {
      if (i < items.length - 1) {
        const curr = items[i];
        const next = items[i + 1];

        // 尝试从外部真实路线结果中查询
        const factualLeg = findRouteLeg(routeLegs, curr.poiId, next.poiId);
        if (factualLeg) {
          curr.transportToNext = factualLeg;
        } else if (curr.location && next.location) {
          // 降级为 Haversine 估算距离，duration 设为 null，明确标记 source
          const distanceMeters = Math.round(
            calculateHaversineDistance(curr.location, next.location)
          );
          curr.transportToNext = {
            mode: transportMode,
            durationMinutes: null,
            distanceMeters,
            source: 'estimated_distance_only'
          };
        } else {
          curr.transportToNext = undefined;
        }
      } else {
        // 当天最后一个行程项不需要下段交通
        items[i].transportToNext = undefined;
      }
    }

    return {
      date: expectedDate,
      dayIndex,
      weatherDate: expectedDate,
      summary: day.summary || `第${dayIndex}天行程概览`,
      items
    };
  });

  // 2. 预算重算与类别校验
  let categories: BudgetCategoryItem[] = [];
  if (rawPlan.budget?.categories && Array.isArray(rawPlan.budget.categories) && rawPlan.budget.categories.length > 0) {
    categories = rawPlan.budget.categories.map((cat) => ({
      category: cat.category,
      estimatedCostCny: Math.max(0, Number(cat.estimatedCostCny) || 0),
      description: cat.description
    }));
  } else {
    // 默认兜底预算类别
    let attractionCost = 0;
    for (const day of hydratedDays) {
      for (const item of day.items) {
        if (item.estimatedCostCny) attractionCost += item.estimatedCostCny;
      }
    }
    categories = [
      { category: '门票与游玩', estimatedCostCny: attractionCost, description: '景点门票及活动预估' },
      { category: '餐饮美食', estimatedCostCny: 150 * peopleCount * hydratedDays.length, description: '正餐及小吃预估' },
      { category: '住宿费用', estimatedCostCny: 300 * Math.max(1, hydratedDays.length - 1), description: '酒店或民宿预估' },
      { category: '市内交通', estimatedCostCny: 50 * peopleCount * hydratedDays.length, description: '公共交通与打车预估' }
    ];
  }

  const totalEstimatedCny = categories.reduce((sum, c) => sum + c.estimatedCostCny, 0);
  const perPersonEstimatedCny = Math.round(totalEstimatedCny / Math.max(1, peopleCount));

  const budgetSummary: BudgetSummary = {
    totalEstimatedCny,
    currency: 'CNY',
    perPersonEstimatedCny,
    categories,
    notes: rawPlan.budget?.notes || []
  };

  // 3. 数据提示 (根据第 19 节异常与降级规则生成标准化 DataNotice)
  const dataNotices: DataNotice[] = (rawPlan.dataNotices || []).map((n) => {
    if (typeof n === 'string') {
      return {
        type: 'other' as const,
        title: '出行提示',
        message: n
      };
    }
    return n;
  });

  const hasClimateReference = weatherList.some((w) => w.weatherType === 'climate_reference');
  if (hasClimateReference && !dataNotices.some((n) => typeof n === 'object' && n.type === 'weather_climate_reference')) {
    dataNotices.push({
      type: 'weather_climate_reference',
      title: '常年气候参考提示',
      message: '部分远期日期的天气展示为历史常年气候统计值，非实时天气预报，出发前请再次核对。'
    });
  }

  const hasUnavailableWeather = weatherList.some((w) => w.weatherType === 'unavailable');
  if (hasUnavailableWeather && !dataNotices.some((n) => n.type === 'weather_unavailable')) {
    dataNotices.push({
      type: 'weather_unavailable',
      title: '天气信息缺失提示',
      message: '部分日期暂无实时天气预报或气候参考数据，建议出行前 3-7 天关注最新天气。'
    });
  }

  const hasEstimatedRoute = hydratedDays.some((day) =>
    day.items.some((item) => item.transportToNext?.source === 'estimated_distance_only')
  );
  if (hasEstimatedRoute && !dataNotices.some((n) => n.type === 'route_estimated_distance_only')) {
    dataNotices.push({
      type: 'route_estimated_distance_only',
      title: '路线耗时需确认',
      message: '部分行程间交通耗时为直线距离估算，建议使用地图导航确认实际用时。'
    });
  }

  const hasUnverifiedHours = hydratedDays.some((day) =>
    day.items.some(
      (item) => item.businessHoursStatus === 'unknown' && (item.type === 'attraction' || item.type === 'food')
    )
  );
  if (hasUnverifiedHours && !dataNotices.some((n) => n.type === 'business_hours_unverified')) {
    dataNotices.push({
      type: 'business_hours_unverified',
      title: '营业时间待核实',
      message: '部分景点或场所营业时间未知，出行前请通过官方渠道确认开放时间。'
    });
  }

  const hasStalePoi = candidatePois.some((p) => (p as any).isStale);
  if (hasStalePoi && !dataNotices.some((n) => n.type === 'poi_data_stale')) {
    dataNotices.push({
      type: 'poi_data_stale',
      title: '地点信息缓存提示',
      message: '部分地点数据来自历史缓存，营业时间或信息可能存在变动，建议出行前核对。'
    });
  }

  const hydratedPlan: TripPlan = {
    schemaVersion: 1,
    destination: {
      name: destination.name,
      adcode: destination.adcode,
      cityCode: destination.cityCode,
      location: destination.location
    },
    startDate,
    endDate,
    peopleCount,
    preferences: rawPlan.preferences || [],
    pace: rawPlan.pace || 'normal',
    weather: weatherList,
    accommodation: accommodationSuggestions.length > 0 ? accommodationSuggestions : (rawPlan.accommodation || []),
    days: hydratedDays,
    budget: budgetSummary,
    transportation: rawPlan.transportation || [],
    tips: rawPlan.tips || [],
    dataNotices
  };

  return {
    plan: hydratedPlan,
    unknownPoiIds: Array.from(new Set(unknownPoiIds))
  };
}

import type {
  AccommodationSuggestion,
  Destination,
  Poi,
  PoiCategory,
  TransportPreference,
  TravelPace,
  UserPreference,
  WeatherInfo
} from '@travel-miniapp/schemas';
import type { MergedTripConstraints } from './constraint-merge.js';
import type { DayGroup } from '../routes/day-grouping.js';

export const PROMPT_VERSION = '2026-08-31.v1';

export interface SimplifiedCandidatePoi {
  poiId: string;
  name: string;
  category: PoiCategory;
  address?: string;
  rating?: number;
  businessHours?: string;
  tags?: string[];
  suggestedDayIndex?: number;
}

export interface SimplifiedWeatherInfo {
  date: string;
  weatherType: string;
  condition: string;
  tempRange: string;
  precipitationMm?: number;
}

export interface SimplifiedTripGenerationContext {
  promptVersion: string;
  destination: {
    name: string;
    adcode: string;
    cityCode: string;
    location: {
      latitude: number;
      longitude: number;
    };
  };
  tripWindow: {
    startDate: string;
    endDate: string;
    totalDays: number;
    peopleCount: number;
    budgetTotal?: number;
  };
  constraints: {
    pace: TravelPace;
    transportPreference: TransportPreference;
    preferences: UserPreference[];
    avoidCategories: PoiCategory[];
    dietaryRestrictions: string[];
    mobility?: string;
    dailyStartTime?: string;
    dailyEndTime?: string;
    isElderlyOrChild: boolean;
    specialNotes: string[];
  };
  dailyWeather: SimplifiedWeatherInfo[];
  accommodation: AccommodationSuggestion[];
  allowedCandidatePois: SimplifiedCandidatePoi[];
  allowedPoiIds: string[];
}

export interface ContextBuilderOptions {
  destination: Destination;
  startDate: string;
  endDate: string;
  peopleCount: number;
  budget?: number;
  mergedConstraints: MergedTripConstraints;
  weatherList?: WeatherInfo[];
  accommodationSuggestions?: AccommodationSuggestion[];
  candidatePois?: Poi[];
  dayGroups?: DayGroup[];
  maxCandidates?: number;
}

/**
 * 估算 Context 对象的 Token 数量 (基于平均字符比率约 3.5 字符/Token)
 */
export function estimateTokens(content: unknown): number {
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  return Math.ceil(text.length / 3.5);
}

function formatBusinessHours(bh: unknown): string | undefined {
  if (!bh) return undefined;
  if (typeof bh === 'string') return bh;
  return JSON.stringify(bh);
}

/**
 * 构建精简、去敏感、带白名单约束的 AI 生成 Context
 */
export function buildTripGenerationContext(
  options: ContextBuilderOptions
): SimplifiedTripGenerationContext {
  const {
    destination,
    startDate,
    endDate,
    peopleCount,
    budget,
    mergedConstraints,
    weatherList = [],
    accommodationSuggestions = [],
    candidatePois = [],
    dayGroups,
    maxCandidates = 20
  } = options;

  // 1. 计算总天数
  const startMs = new Date(`${startDate}T00:00:00Z`).getTime();
  const endMs = new Date(`${endDate}T00:00:00Z`).getTime();
  const totalDays = Math.max(
    1,
    Math.round((endMs - startMs) / (24 * 3600 * 1000)) + 1
  );

  // 2. 精简天气数据（删除原始请求/脱敏信息，仅保留规划相关指标）
  const dailyWeather: SimplifiedWeatherInfo[] = weatherList.map((w) => {
    const tempRange =
      w.tempMinC != null && w.tempMaxC != null
        ? `${w.tempMinC}°C ~ ${w.tempMaxC}°C`
        : '气温数据参考常年平均';
    return {
      date: w.date,
      weatherType: w.weatherType,
      condition: w.condition,
      tempRange,
      precipitationMm: w.precipitationMm ?? 0
    };
  });

  // 3. 提取候选 POI 并应用数量上限 (严格限制在 15~20 个候选)
  const candidatePoiMap = new Map<string, SimplifiedCandidatePoi>();
  const effectiveMax = Math.max(1, Math.min(maxCandidates, 20));

  if (dayGroups && dayGroups.length > 0) {
    for (const group of dayGroups) {
      for (const scored of group.pois) {
        if (candidatePoiMap.size >= effectiveMax) break;
        const p = scored.poi;
        if (p && p.providerPoiId && !candidatePoiMap.has(p.providerPoiId)) {
          candidatePoiMap.set(p.providerPoiId, {
            poiId: p.providerPoiId,
            name: p.name,
            category: p.category,
            address: p.address,
            rating: p.rating ?? undefined,
            businessHours: formatBusinessHours(p.businessHours),
            tags: p.tags?.slice(0, 3),
            suggestedDayIndex: group.dayIndex
          });
        }
      }
      if (candidatePoiMap.size >= effectiveMax) break;
    }
  }

  // 若通过 dayGroups 提取的数量不足，则补充 candidatePois
  if (candidatePoiMap.size < effectiveMax) {
    for (const p of candidatePois) {
      if (candidatePoiMap.size >= effectiveMax) break;
      if (p && p.providerPoiId && !candidatePoiMap.has(p.providerPoiId)) {
        candidatePoiMap.set(p.providerPoiId, {
          poiId: p.providerPoiId,
          name: p.name,
          category: p.category,
          address: p.address,
          rating: p.rating ?? undefined,
          businessHours: formatBusinessHours(p.businessHours),
          tags: p.tags?.slice(0, 3)
        });
      }
    }
  }

  const allowedCandidatePois = Array.from(candidatePoiMap.values());
  const allowedPoiIds = allowedCandidatePois.map((p) => p.poiId);

  // 4. 精简住宿区域建议（排除多余内部字段）
  const simplifiedAccommodation: AccommodationSuggestion[] = accommodationSuggestions.map((acc) => ({
    areaName: acc.areaName,
    anchorPoi: acc.anchorPoi,
    location: acc.location,
    targetCrowd: acc.targetCrowd,
    transportNote: acc.transportNote,
    budgetTier: acc.budgetTier,
    recommendedReason: acc.recommendedReason
  }));

  return {
    promptVersion: PROMPT_VERSION,
    destination: {
      name: destination.name,
      adcode: destination.adcode,
      cityCode: destination.cityCode,
      location: destination.location
    },
    tripWindow: {
      startDate,
      endDate,
      totalDays,
      peopleCount,
      budgetTotal: budget
    },
    constraints: {
      pace: mergedConstraints.pace,
      transportPreference: mergedConstraints.transportPreference,
      preferences: mergedConstraints.preferences,
      avoidCategories: mergedConstraints.avoidCategories,
      dietaryRestrictions: mergedConstraints.dietaryRestrictions,
      mobility: mergedConstraints.mobility,
      dailyStartTime: mergedConstraints.dailyStartTime,
      dailyEndTime: mergedConstraints.dailyEndTime,
      isElderlyOrChild: mergedConstraints.isElderlyOrChild,
      specialNotes: mergedConstraints.specialNotes
    },
    dailyWeather,
    accommodation: simplifiedAccommodation,
    allowedCandidatePois,
    allowedPoiIds
  };
}


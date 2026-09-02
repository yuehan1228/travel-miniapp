import type { GeoPoint, Poi, RouteLeg, TravelPace } from '@travel-miniapp/schemas';
import type { WeatherConstraintEvaluation } from '../weather/weather.rules.js';
import { calculateHaversineDistance } from '../routes/haversine.js';
import { PACE_CAPACITY_CONFIG } from '../routes/route.config.js';

export type TripItemType = 'attraction' | 'food' | 'transport' | 'accommodation' | 'rest';

export interface ValidatableTripItem {
  clientId?: string;
  type: TripItemType;
  poiId?: string | null;
  name: string;
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
  description?: string;
  recommendationReason?: string;
  address?: string | null;
  location?: GeoPoint | null;
  businessHours?: string | null;
  businessHoursStatus?: 'verified' | 'unknown' | 'conflict';
  transportToNext?: RouteLeg | null;
  estimatedCostCny?: number | null;
}

export interface ValidatableTripDay {
  date: string;
  dayIndex: number;
  items: ValidatableTripItem[];
}

export interface TripBusinessValidationOptions {
  pace?: TravelPace;
  allowedPois?: Poi[];
  weatherEvaluations?: WeatherConstraintEvaluation[];
  isElderlyOrChild?: boolean;
  maxDistanceBetweenAdjacentKm?: number;
}

export interface BusinessValidationError {
  code: string;
  path: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface TripValidationResult {
  isValid: boolean;
  errors: BusinessValidationError[];
  warnings: BusinessValidationError[];
}

/**
 * 将 HH:mm 格式时间转换为自当日 00:00 起的分钟数
 */
export function timeToMinutes(timeStr: string): number {
  if (!timeStr || typeof timeStr !== 'string') return -1;
  const parts = timeStr.trim().split(':');
  if (parts.length !== 2) return -1;
  const hours = parseInt(parts[0], 10);
  const minutes = parseInt(parts[1], 10);
  if (isNaN(hours) || isNaN(minutes) || hours < 0 || hours > 24 || minutes < 0 || minutes >= 60) {
    return -1;
  }
  return hours * 60 + minutes;
}

/**
 * 将分钟数转换为 HH:mm 格式时间
 */
export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(totalMinutes)));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * 解析常见营业时间文本区间 (如 "09:00-17:00", "08:30~18:00", "全天开放")
 */
export function parseBusinessHoursRange(
  rawHours?: string | null
): { openMinutes: number; closeMinutes: number } | null {
  if (!rawHours || typeof rawHours !== 'string') return null;
  const trimmed = rawHours.trim();

  if (trimmed.includes('全天') || trimmed.includes('24小时')) {
    return { openMinutes: 0, closeMinutes: 24 * 60 };
  }

  // 匹配格式: 09:00-18:00 或 9:30~17:30
  const match = trimmed.match(/(\d{1,2}:\d{2})\s*[-~至到]\s*(\d{1,2}:\d{2})/);
  if (!match) return null;

  const openMinutes = timeToMinutes(match[1]);
  const closeMinutes = timeToMinutes(match[2]);

  if (openMinutes === -1 || closeMinutes === -1) return null;

  return { openMinutes, closeMinutes };
}

/**
 * 执行全面的 Trip 业务规则校验（确定性输出机器可读错误与路径列表）
 */
export function validateTripBusinessRules(
  days: ValidatableTripDay[],
  options: TripBusinessValidationOptions = {}
): TripValidationResult {
  const errors: BusinessValidationError[] = [];
  const warnings: BusinessValidationError[] = [];

  const pace = options.pace || 'normal';
  const paceConfig = PACE_CAPACITY_CONFIG[pace] || PACE_CAPACITY_CONFIG.normal;
  const isElderly = options.isElderlyOrChild || pace === 'relaxed';

  // 速度与人群对应的硬性边界
  const maxAttractions = isElderly ? Math.min(3, paceConfig.maxAttractionsPerDay) : paceConfig.maxAttractionsPerDay;
  const latestEndMinutes = isElderly ? 20 * 60 : pace === 'intensive' ? 22 * 60 : 21 * 60;
  const earliestStartMinutes = isElderly ? 8 * 60 + 30 : 7 * 60 + 30;

  const allowedPoiIdSet = options.allowedPois ? new Set(options.allowedPois.map((p) => p.providerPoiId)) : null;
  const seenPoiIds = new Set<string>();

  for (let d = 0; d < days.length; d++) {
    const day = days[d];
    const dayPath = `days[${d}]`;
    let attractionCount = 0;

    // 天气约束匹配
    const weatherEval = options.weatherEvaluations?.find((w) => w.date === day.date);

    for (let i = 0; i < day.items.length; i++) {
      const item = day.items[i];
      const itemPath = `${dayPath}.items[${i}]`;

      // 1. 时间基础格式与合法性
      const startMin = timeToMinutes(item.startTime);
      const endMin = timeToMinutes(item.endTime);

      if (startMin === -1 || endMin === -1) {
        errors.push({
          code: 'INVALID_TIME_FORMAT',
          path: `${itemPath}.time`,
          message: `项目时间格式不合法: ${item.startTime} - ${item.endTime}`,
          severity: 'error'
        });
        continue;
      }

      if (startMin >= endMin) {
        errors.push({
          code: 'TIME_ORDER_INVALID',
          path: `${itemPath}.startTime`,
          message: `开始时间 (${item.startTime}) 必须早于结束时间 (${item.endTime})`,
          severity: 'error'
        });
      }

      // 2. 最早出发与最晚结束时间约束
      if (i === 0 && startMin < earliestStartMinutes) {
        warnings.push({
          code: 'DAY_STARTS_TOO_EARLY',
          path: `${itemPath}.startTime`,
          message: `当天出发过早 (${item.startTime})，建议不早于 ${minutesToTime(earliestStartMinutes)}`,
          severity: 'warning'
        });
      }

      if (i === day.items.length - 1 && endMin > latestEndMinutes) {
        errors.push({
          code: 'DAY_ENDS_TOO_LATE',
          path: `${itemPath}.endTime`,
          message: `行程结束时间 (${item.endTime}) 超过限制 (${minutesToTime(latestEndMinutes)})`,
          severity: 'error'
        });
      }

      // 3. 时间重叠与交通换乘连贯性校验
      if (i > 0) {
        const prevItem = day.items[i - 1];
        const prevEndMin = timeToMinutes(prevItem.endTime);
        const transitMin = prevItem.transportToNext?.durationMinutes ?? 0;
        const earliestFeasibleStart = prevEndMin + transitMin;

        if (startMin < prevEndMin) {
          errors.push({
            code: 'TIME_OVERLAP',
            path: `${itemPath}.startTime`,
            message: `与前一项 [${prevItem.name}] 时间重叠 (前项结束: ${prevItem.endTime}, 本项开始: ${item.startTime})`,
            severity: 'error'
          });
        } else if (startMin < earliestFeasibleStart) {
          warnings.push({
            code: 'INSUFFICIENT_TRANSIT_TIME',
            path: `${itemPath}.startTime`,
            message: `前段交通需 ${transitMin} 分钟，当前预留交通时间不足 (${startMin - prevEndMin} 分钟)`,
            severity: 'warning'
          });
        }
      }

      // 4. 景点与餐饮容量统计
      if (item.type === 'attraction') {
        attractionCount++;
        const stayDuration = endMin - startMin;

        if (isElderly && stayDuration < 60) {
          warnings.push({
            code: 'STAY_TOO_SHORT',
            path: `${itemPath}.duration`,
            message: `慢节奏/家庭出行景点建议停留不少于 60 分钟 (当前: ${stayDuration} 分钟)`,
            severity: 'warning'
          });
        }
      }

      // 5. POI 白名单引用完整性与全行程去重
      if (item.poiId) {
        if (allowedPoiIdSet && !allowedPoiIdSet.has(item.poiId)) {
          errors.push({
            code: 'UNKNOWN_POI_REFERENCE',
            path: `${itemPath}.poiId`,
            message: `引用的 POI [${item.poiId}] 不在允许的事实白名单中`,
            severity: 'error'
          });
        }

        if (item.type !== 'accommodation') {
          if (seenPoiIds.has(item.poiId)) {
            errors.push({
              code: 'DUPLICATE_POI',
              path: `${itemPath}.poiId`,
              message: `地点 [${item.name}] 在全行程中重复出现`,
              severity: 'error'
            });
          }
          seenPoiIds.add(item.poiId);
        }
      }

      // 6. 营业时间冲突校验
      if (item.businessHours) {
        const parsedHours = parseBusinessHoursRange(item.businessHours);
        if (parsedHours) {
          if (startMin < parsedHours.openMinutes || endMin > parsedHours.closeMinutes) {
            errors.push({
              code: 'BUSINESS_HOURS_CONFLICT',
              path: `${itemPath}.businessHoursStatus`,
              message: `行程时间 (${item.startTime}-${item.endTime}) 超出营业时间 (${item.businessHours})`,
              severity: 'error'
            });
          }
        }
      }

      // 7. 天气与户外冲突校验
      if (weatherEval) {
        if (weatherEval.indoorRecommended && item.type === 'attraction') {
          const isOutdoor = (item.description || item.name).includes('户外') || (item.description || item.name).includes('登山') || (item.description || item.name).includes('徒步');
          if (isOutdoor) {
            warnings.push({
              code: 'WEATHER_OUTDOOR_VIOLATION',
              path: `${itemPath}.weather`,
              message: `当日有降雨/恶劣天气，不建议安排较长户外行程 [${item.name}]`,
              severity: 'warning'
            });
          }
        }
      }

      // 8. 超远跨度校验
      if (i > 0 && item.location && day.items[i - 1].location) {
        const maxDistMeters = (options.maxDistanceBetweenAdjacentKm ?? 50) * 1000;
        const dist = calculateHaversineDistance(day.items[i - 1].location!, item.location);
        if (dist > maxDistMeters) {
          warnings.push({
            code: 'LONG_DISTANCE_JUMP',
            path: `${itemPath}.location`,
            message: `同日相邻行程距离过远 (${(dist / 1000).toFixed(1)}km)，建议拆分到不同天`,
            severity: 'warning'
          });
        }
      }
    }

    // 9. 单日景点容量超限校验
    if (attractionCount > maxAttractions) {
      errors.push({
        code: 'OVER_CAPACITY',
        path: dayPath,
        message: `单日主要景点数 (${attractionCount}) 超过 ${pace} 节奏上限 (${maxAttractions})`,
        severity: 'error'
      });
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings
  };
}


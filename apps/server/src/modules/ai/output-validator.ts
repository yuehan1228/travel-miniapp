import {
  TripPlanSchema,
  Value,
  type Destination,
  type Poi,
  type TravelPace,
  type TripPlan
} from '@travel-miniapp/schemas';
import type { WeatherConstraintEvaluation } from '../weather/weather.rules.js';
import {
  validateTripBusinessRules,
  type BusinessValidationError
} from '../trips/trip-business-validator.js';

export interface OutputValidationError {
  code: string;
  path: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface OutputValidationOptions {
  destination?: Destination;
  startDate?: string;
  endDate?: string;
  peopleCount?: number;
  pace?: TravelPace;
  allowedPois?: Poi[];
  allowedPoiIds?: string[];
  weatherEvaluations?: WeatherConstraintEvaluation[];
  isElderlyOrChild?: boolean;
  maxDistanceBetweenAdjacentKm?: number;
}

export interface OutputValidationResult {
  isValid: boolean;
  errors: OutputValidationError[];
  warnings: OutputValidationError[];
  plan?: TripPlan;
}

function computeDateForDay(startDate: string, offsetDays: number): string {
  const date = new Date(`${startDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

/**
 * 校验 AI 输出的 TripPlan 候选对象
 * 包含 TypeBox JSON Schema 校验、天数与日期对齐校验及确定性业务规则校验
 */
export function validateAiTripOutput(
  candidate: unknown,
  options: OutputValidationOptions = {}
): OutputValidationResult {
  const errors: OutputValidationError[] = [];
  const warnings: OutputValidationError[] = [];

  // 1. 基础对象检查
  if (!candidate || typeof candidate !== 'object') {
    return {
      isValid: false,
      errors: [
        {
          code: 'SCHEMA_INVALID_ROOT',
          path: '#',
          message: 'AI output must be a non-null JSON object',
          severity: 'error'
        }
      ],
      warnings: []
    };
  }

  // 2. TypeBox JSON Schema 校验
  const isSchemaValid = Value.Check(TripPlanSchema, candidate);
  if (!isSchemaValid) {
    const valueErrors = Value.Errors(TripPlanSchema, candidate);
    for (const err of valueErrors) {
      errors.push({
        code: 'SCHEMA_VALIDATION_ERROR',
        path: err.path || '#',
        message: err.message || 'Field validation failed against TripPlanSchema',
        severity: 'error'
      });
    }
    return {
      isValid: false,
      errors,
      warnings
    };
  }

  const plan = candidate as TripPlan;

  // 3. Schema 版本校验
  if (plan.schemaVersion !== 1) {
    errors.push({
      code: 'INVALID_SCHEMA_VERSION',
      path: 'schemaVersion',
      message: `Expected schemaVersion to be 1, got ${plan.schemaVersion}`,
      severity: 'error'
    });
  }

  // 4. 日期范围与天数对齐校验
  if (options.startDate && options.endDate) {
    const startMs = Date.parse(options.startDate);
    const endMs = Date.parse(options.endDate);
    if (!isNaN(startMs) && !isNaN(endMs)) {
      const expectedDays = Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)) + 1;
      if (Array.isArray(plan.days) && plan.days.length !== expectedDays) {
        errors.push({
          code: 'DAY_COUNT_MISMATCH',
          path: 'days',
          message: `Trip days count (${plan.days.length}) does not match date range (${expectedDays} days)`,
          severity: 'error'
        });
      }
    }
  }

  // 5. 单日 dayIndex 与日期对齐校验
  if (Array.isArray(plan.days)) {
    for (let d = 0; d < plan.days.length; d++) {
      const day = plan.days[d];
      const expectedDayIndex = d + 1;
      if (day.dayIndex !== expectedDayIndex) {
        errors.push({
          code: 'INVALID_DAY_INDEX',
          path: `days[${d}].dayIndex`,
          message: `Expected dayIndex ${expectedDayIndex}, got ${day.dayIndex}`,
          severity: 'error'
        });
      }
      if (options.startDate) {
        const expectedDate = computeDateForDay(options.startDate, d);
        if (day.date !== expectedDate) {
          errors.push({
            code: 'INVALID_DAY_DATE',
            path: `days[${d}].date`,
            message: `Expected date ${expectedDate}, got ${day.date}`,
            severity: 'error'
          });
        }
      }
    }
  }

  // 6. 构造 POI 白名单用于业务校验
  let effectiveAllowedPois = options.allowedPois;
  if (!effectiveAllowedPois && options.allowedPoiIds) {
    effectiveAllowedPois = options.allowedPoiIds.map((id) => ({
      providerPoiId: id,
      provider: 'amap',
      cityAdcode: '',
      cityName: '',
      name: '',
      address: '',
      location: { latitude: 0, longitude: 0 },
      category: 'other' as const,
      description: null,
      businessHours: null,
      rating: null,
      tags: [],
      images: []
    }));
  }

  // 7. 执行业务规则校验（时间顺序/重叠、容量、POI白名单引用、重复、营业时间、天气等）
  const businessValidation = validateTripBusinessRules(plan.days || [], {
    pace: options.pace ?? plan.pace,
    allowedPois: effectiveAllowedPois,
    weatherEvaluations: options.weatherEvaluations,
    isElderlyOrChild: options.isElderlyOrChild,
    maxDistanceBetweenAdjacentKm: options.maxDistanceBetweenAdjacentKm
  });

  for (const err of businessValidation.errors) {
    errors.push({
      code: err.code,
      path: err.path,
      message: err.message,
      severity: 'error'
    });
  }

  for (const warn of businessValidation.warnings) {
    warnings.push({
      code: warn.code,
      path: warn.path,
      message: warn.message,
      severity: 'warning'
    });
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    plan: errors.length === 0 ? plan : undefined
  };
}


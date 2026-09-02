import assert from 'node:assert/strict';
import test from 'node:test';
import { Value } from '@sinclair/typebox/value';
import { WechatLoginInputSchema, WechatLoginResponseDataSchema } from './auth.js';
import { GeoPointSchema } from './common.js';
import { CreateTripInputSchema } from './trip-input.js';
import {
  GetWeatherQuerySchema,
  WeatherInfoSchema,
  WeatherTypeSchema
} from './weather.js';
import {
  DestinationSchema,
  PoiCategorySchema,
  PoiSchema,
  PoiSearchInputSchema,
  PoiSummarySchema
} from './poi.js';
import {
  RouteInputSchema,
  RouteLegSchema,
  RouteLegSourceSchema,
  TransportModeSchema
} from './route.js';
import {
  BudgetSummarySchema,
  BudgetTierSchema,
  BusinessHoursStatusSchema,
  CostBasisSchema,
  DataNoticeSchema,
  DataNoticeTypeSchema,
  TripItemSchema,
  TripItemTypeSchema,
  TripPlanSchema
} from './trip-plan.js';
import {
  DietaryRestrictionSchema,
  MobilityPreferenceSchema,
  ParsedConstraintsSchema
} from './ai-constraint.js';
import {
  SetFavoriteInputSchema,
  SetFavoriteResponseDataSchema
} from './favorite.js';
import {
  AdjustTripInputSchema,
  AdjustTripResponseDataSchema,
  ListTripsQuerySchema,
  RefreshWeatherInputSchema,
  RefreshWeatherResponseDataSchema,
  RegenerateDayInputSchema,
  RegenerateDayResponseDataSchema,
  ReplaceItemInputSchema,
  ReplaceItemResponseDataSchema,
  TripDetailSchema,
  TripSummarySchema
} from './trip.js';


test('shared schemas reject invalid enums and extra properties', () => {
  assert.equal(Value.Check(GeoPointSchema, { latitude: 31.2, longitude: 121.5 }), true);
  assert.equal(Value.Check(GeoPointSchema, { latitude: 31.2, longitude: 121.5, city: 'Shanghai' }), false);
  assert.equal(Value.Check(GeoPointSchema, { latitude: 95.0, longitude: 121.5 }), false, 'Rejects latitude > 90');
  assert.equal(Value.Check(GeoPointSchema, { latitude: 31.2, longitude: 185.0 }), false, 'Rejects longitude > 180');

  const input = {
    destination: 'Shanghai',
    startDate: '2026-09-01',
    endDate: '2026-09-03',
    peopleCount: 2,
    preferences: ['food'],
    pace: 'normal',
    transportPreference: 'public_transit'
  };

  assert.equal(Value.Check(CreateTripInputSchema, input), true);
  assert.equal(Value.Check(CreateTripInputSchema, { ...input, pace: 'fast' }), false);
  assert.equal(Value.Check(CreateTripInputSchema, { ...input, unknown: true }), false);

  assert.equal(Value.Check(WechatLoginInputSchema, { code: 'valid_code' }), true);
  assert.equal(Value.Check(WechatLoginInputSchema, { code: '' }), false);
  assert.equal(Value.Check(WechatLoginInputSchema, { code: 'valid', extra: 1 }), false);

  assert.equal(
    Value.Check(WechatLoginResponseDataSchema, {
      token: 'jwt_token',
      expiresAt: '2026-09-07T00:00:00.000Z',
      user: {
        id: '11111111-1111-1111-1111-111111111111',
        nickname: null,
        avatarUrl: null
      }
    }),
    true
  );

  // WeatherType tests: only forecast, climate_reference, unavailable allowed
  assert.equal(Value.Check(WeatherTypeSchema, 'forecast'), true);
  assert.equal(Value.Check(WeatherTypeSchema, 'climate_reference'), true);
  assert.equal(Value.Check(WeatherTypeSchema, 'unavailable'), true);
  assert.equal(Value.Check(WeatherTypeSchema, 'ai_estimated'), false);
  assert.equal(Value.Check(WeatherTypeSchema, 'historical_guess'), false);

  // WeatherInfo schema tests
  const validWeather = {
    date: '2026-09-01',
    weatherType: 'forecast',
    condition: '多云',
    tempMinC: 22,
    tempMaxC: 30,
    precipitationMm: 0,
    windScale: '2级',
    airQuality: '优',
    sourceName: 'QWeather',
    sourceUpdatedAt: '2026-08-31T12:00:00.000Z',
    confidenceNote: '7日精准预报'
  };
  assert.equal(Value.Check(WeatherInfoSchema, validWeather), true);
  // Partial weather (such as LLM generation or simplified weather) is valid
  assert.equal(
    Value.Check(WeatherInfoSchema, {
      date: '2026-09-01',
      weatherType: 'forecast',
      condition: '多云',
      tempRange: '20°C ~ 28°C'
    }),
    true
  );
  assert.equal(Value.Check(WeatherInfoSchema, { ...validWeather, date: 'invalid-date' }), false);
  assert.equal(Value.Check(WeatherInfoSchema, { ...validWeather, weatherType: 'ai_estimated' }), false);
  assert.equal(Value.Check(WeatherInfoSchema, { ...validWeather, humidity: 80 }), false);

  // Query schema tests
  assert.equal(
    Value.Check(GetWeatherQuerySchema, {
      destination: '成都市',
      startDate: '2026-09-01',
      endDate: '2026-09-05'
    }),
    true
  );
  assert.equal(
    Value.Check(GetWeatherQuerySchema, {
      destination: '',
      startDate: '2026-09-01',
      endDate: '2026-09-05'
    }),
    false
  );
});

test('POI & Destination schemas: validate coordinates, categories, and reject extra fields', () => {
  // Destination
  const validDestination = {
    name: '成都市',
    adcode: '510100',
    cityCode: '028',
    location: { latitude: 30.5728, longitude: 104.0668 }
  };
  assert.equal(Value.Check(DestinationSchema, validDestination), true);
  assert.equal(Value.Check(DestinationSchema, { ...validDestination, location: { latitude: 99.9, longitude: 104 } }), false);
  assert.equal(Value.Check(DestinationSchema, { ...validDestination, extraField: 'bad' }), false);

  // PoiCategory
  assert.equal(Value.Check(PoiCategorySchema, 'attraction'), true);
  assert.equal(Value.Check(PoiCategorySchema, 'food'), true);
  assert.equal(Value.Check(PoiCategorySchema, 'museum'), true);
  assert.equal(Value.Check(PoiCategorySchema, 'shopping'), true);
  assert.equal(Value.Check(PoiCategorySchema, 'invalid_cat'), false);

  // Poi
  const validPoi = {
    provider: 'amap',
    providerPoiId: 'B00140W123',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '杜甫草堂博物馆',
    address: '四川省成都市青羊区草堂路28号',
    location: { latitude: 30.6603, longitude: 104.0289 },
    category: 'museum',
    description: '中国唐代大诗人杜甫流寓成都时的故居。',
    businessHours: '09:00-18:00',
    rating: 4.7,
    images: ['https://example.com/dfct.jpg'],
    tags: ['历史古迹', '人文景观'],
    sourceUpdatedAt: '2026-08-31T00:00:00Z'
  };
  assert.equal(Value.Check(PoiSchema, validPoi), true);
  assert.equal(Value.Check(PoiSchema, { ...validPoi, rating: 5.5 }), false, 'Rejects rating > 5');
  assert.equal(Value.Check(PoiSchema, { ...validPoi, rating: -0.5 }), false, 'Rejects negative rating');
  assert.equal(Value.Check(PoiSchema, { ...validPoi, location: { latitude: -95, longitude: 100 } }), false);
  assert.equal(Value.Check(PoiSchema, { ...validPoi, category: 'unknown_cat' }), false);

  // PoiSearchInput
  assert.equal(Value.Check(PoiSearchInputSchema, { adcode: '510100', category: 'attraction', page: 1, pageSize: 20 }), true);
  assert.equal(Value.Check(PoiSearchInputSchema, { pageSize: 100 }), false, 'Rejects pageSize > 50');

  // PoiSummary
  assert.equal(
    Value.Check(PoiSummarySchema, {
      providerPoiId: 'B001',
      name: '春熙路',
      address: '成都市锦江区',
      location: { latitude: 30.6586, longitude: 104.0818 },
      category: 'shopping',
      rating: 4.6,
      images: [],
      tags: ['商圈']
    }),
    true
  );
});

test('Route schemas: reject negative duration and negative distance', () => {
  // TransportMode
  assert.equal(Value.Check(TransportModeSchema, 'public_transit'), true);
  assert.equal(Value.Check(TransportModeSchema, 'taxi'), true);
  assert.equal(Value.Check(TransportModeSchema, 'driving'), true);
  assert.equal(Value.Check(TransportModeSchema, 'walk_transit'), true);
  assert.equal(Value.Check(TransportModeSchema, 'airplane'), false);

  // RouteLegSource
  assert.equal(Value.Check(RouteLegSourceSchema, 'route_provider'), true);
  assert.equal(Value.Check(RouteLegSourceSchema, 'estimated_distance_only'), true);
  assert.equal(Value.Check(RouteLegSourceSchema, 'ai_guess'), false);

  // Valid RouteLeg from provider
  const validLeg = {
    mode: 'public_transit',
    durationMinutes: 30,
    distanceMeters: 4500,
    source: 'route_provider'
  };
  assert.equal(Value.Check(RouteLegSchema, validLeg), true);

  // Valid RouteLeg fallback
  const fallbackLeg = {
    mode: 'taxi',
    durationMinutes: null,
    distanceMeters: 6000,
    source: 'estimated_distance_only'
  };
  assert.equal(Value.Check(RouteLegSchema, fallbackLeg), true);

  // Acceptance criteria: Rejects negative duration
  assert.equal(Value.Check(RouteLegSchema, { ...validLeg, durationMinutes: -5 }), false, 'Must reject negative duration');

  // Acceptance criteria: Rejects negative distance
  assert.equal(Value.Check(RouteLegSchema, { ...validLeg, distanceMeters: -100 }), false, 'Must reject negative distance');

  // Rejects invalid source
  assert.equal(Value.Check(RouteLegSchema, { ...validLeg, source: 'invalid_source' }), false);

  // RouteInput
  const validRouteInput = {
    origin: { latitude: 30.6586, longitude: 104.0818 },
    destination: { latitude: 30.6603, longitude: 104.0289 },
    mode: 'taxi',
    cityCode: '028'
  };
  assert.equal(Value.Check(RouteInputSchema, validRouteInput), true);
  assert.equal(Value.Check(RouteInputSchema, { ...validRouteInput, origin: { latitude: 100, longitude: 104 } }), false);
});

test('TripPlan JSON Schema: validate full plan fixture, sub-schemas, enums, formats, and reject invalid fields', () => {
  const validPlan = {
    schemaVersion: 1,
    destination: {
      name: '成都市',
      adcode: '510100',
      cityCode: '028',
      location: { latitude: 30.5728, longitude: 104.0668 }
    },
    startDate: '2026-09-01',
    endDate: '2026-09-02',
    peopleCount: 2,
    preferences: ['culture', 'food'],
    pace: 'normal',
    weather: [
      {
        date: '2026-09-01',
        weatherType: 'forecast',
        condition: '晴',
        tempMinC: 20,
        tempMaxC: 28,
        precipitationMm: 0,
        windScale: '2级',
        airQuality: '优',
        sourceName: 'QWeather',
        sourceUpdatedAt: '2026-08-31T08:00:00.000Z',
        confidenceNote: '7天精准预报'
      },
      {
        date: '2026-09-02',
        weatherType: 'forecast',
        condition: '多云',
        tempMinC: 21,
        tempMaxC: 29,
        precipitationMm: 0,
        windScale: '1级',
        airQuality: '优',
        sourceName: 'QWeather',
        sourceUpdatedAt: '2026-08-31T08:00:00.000Z',
        confidenceNote: '7天精准预报'
      }
    ],
    accommodation: [
      {
        areaName: '春熙路/太古里商圈',
        anchorPoi: '春熙路地铁站',
        location: { latitude: 30.6586, longitude: 104.0818 },
        targetCrowd: '年轻游客、购物及美食爱好者',
        transportNote: '地铁2/3号线交汇，交通极为便利',
        budgetTier: 'comfort',
        recommendedReason: '地处核心商圈，餐饮购物与交通出行便利'
      }
    ],
    days: [
      {
        date: '2026-09-01',
        dayIndex: 1,
        weatherDate: '2026-09-01',
        summary: '探访成都历史文脉与特色街区',
        items: [
          {
            clientId: 'item-d1-1',
            type: 'attraction',
            poiId: 'B00140W123',
            name: '成都杜甫草堂博物馆',
            startTime: '09:00',
            endTime: '11:30',
            description: '游览唐代大诗人杜甫故居，感受诗意清幽园林。',
            recommendationReason: '成都历史人文地标，绿树成荫适合上午游览。',
            address: '青羊区草堂路28号',
            location: { latitude: 30.6603, longitude: 104.0289 },
            estimatedCostCny: 50,
            costBasis: 'provider',
            businessHoursStatus: 'verified',
            transportToNext: {
              mode: 'public_transit',
              durationMinutes: 25,
              distanceMeters: 3500,
              source: 'route_provider'
            },
            tips: ['建议租借语音讲解', '注意防蚊']
          },
          {
            clientId: 'item-d1-2',
            type: 'food',
            poiId: 'B00140FOOD',
            name: '陈麻婆豆腐(青羊店)',
            startTime: '12:00',
            endTime: '13:00',
            description: '品尝传统川味麻婆豆腐及地道小吃。',
            recommendationReason: '老字号川菜代表，距离草堂较近。',
            address: '青羊区西玉龙街',
            location: { latitude: 30.665, longitude: 104.045 },
            estimatedCostCny: 70,
            costBasis: 'model_estimate',
            businessHoursStatus: 'verified',
            tips: ['招牌麻婆豆腐必点', '就餐高峰可能需排队']
          }
        ]
      }
    ],
    budget: {
      totalEstimatedCny: 1200,
      currency: 'CNY',
      perPersonEstimatedCny: 600,
      categories: [
        { category: '门票', estimatedCostCny: 100, description: '杜甫草堂门票两张' },
        { category: '餐饮', estimatedCostCny: 300, description: '午餐及特色小吃' },
        { category: '住宿', estimatedCostCny: 700, description: '春熙路附近酒店一晚' },
        { category: '市内交通', estimatedCostCny: 100, description: '地铁与打车预估' }
      ],
      notes: ['以上为两人出行预估总额']
    },
    transportation: [
      {
        type: 'arrival_departure',
        title: '抵离交通建议',
        description: '成都天府国际机场可乘地铁18号线至市区；双流机场乘10号线直达。',
        tips: ['天府机场距市区约50公里，预留充足时间']
      }
    ],
    tips: [
      '成都夏季天气多变，随身携带雨具',
      '川菜偏麻辣，初次尝试可要求微辣'
    ],
    dataNotices: [
      {
        type: 'weather_climate_reference',
        title: '天气预报提示',
        message: '展示数据来自和风天气预报接口'
      }
    ]
  };

  // 1. Valid fixture passes
  assert.equal(Value.Check(TripPlanSchema, validPlan), true);

  // 2. schemaVersion must be 1
  assert.equal(Value.Check(TripPlanSchema, { ...validPlan, schemaVersion: 2 }), false);

  // 3. Reject missing required fields in TripPlan
  const { days, ...missingDays } = validPlan;
  assert.equal(Value.Check(TripPlanSchema, missingDays), false);

  const { budget, ...missingBudget } = validPlan;
  assert.equal(Value.Check(TripPlanSchema, missingBudget), false);

  const { weather, ...missingWeather } = validPlan;
  assert.equal(Value.Check(TripPlanSchema, missingWeather), false);

  // 4. Reject extra properties in root and nested objects (additionalProperties: false)
  assert.equal(Value.Check(TripPlanSchema, { ...validPlan, extraRootField: 'not allowed' }), false);
  assert.equal(
    Value.Check(TripPlanSchema, {
      ...validPlan,
      days: [{ ...validPlan.days[0], extraDayField: true }]
    }),
    false
  );
  assert.equal(
    Value.Check(TripPlanSchema, {
      ...validPlan,
      days: [
        {
          ...validPlan.days[0],
          items: [{ ...validPlan.days[0].items[0], extraItemField: 'bad' }]
        }
      ]
    }),
    false
  );

  // 5. Enum validation tests
  assert.equal(Value.Check(TripItemTypeSchema, 'attraction'), true);
  assert.equal(Value.Check(TripItemTypeSchema, 'food'), true);
  assert.equal(Value.Check(TripItemTypeSchema, 'transport'), true);
  assert.equal(Value.Check(TripItemTypeSchema, 'accommodation'), true);
  assert.equal(Value.Check(TripItemTypeSchema, 'rest'), true);
  assert.equal(Value.Check(TripItemTypeSchema, 'invalid_type'), false);

  assert.equal(Value.Check(CostBasisSchema, 'provider'), true);
  assert.equal(Value.Check(CostBasisSchema, 'user_input'), true);
  assert.equal(Value.Check(CostBasisSchema, 'model_estimate'), true);
  assert.equal(Value.Check(CostBasisSchema, 'unknown'), true);
  assert.equal(Value.Check(CostBasisSchema, 'ai_guess'), false);

  assert.equal(Value.Check(BusinessHoursStatusSchema, 'verified'), true);
  assert.equal(Value.Check(BusinessHoursStatusSchema, 'unknown'), true);
  assert.equal(Value.Check(BusinessHoursStatusSchema, 'conflict'), true);
  assert.equal(Value.Check(BusinessHoursStatusSchema, 'maybe'), false);

  assert.equal(Value.Check(BudgetTierSchema, 'economy'), true);
  assert.equal(Value.Check(BudgetTierSchema, 'comfort'), true);
  assert.equal(Value.Check(BudgetTierSchema, 'luxury'), true);
  assert.equal(Value.Check(BudgetTierSchema, 'unspecified'), true);
  assert.equal(Value.Check(BudgetTierSchema, 'cheap'), false);

  assert.equal(Value.Check(DataNoticeTypeSchema, 'weather_climate_reference'), true);
  assert.equal(Value.Check(DataNoticeTypeSchema, 'weather_unavailable'), true);
  assert.equal(Value.Check(DataNoticeTypeSchema, 'route_estimated_distance_only'), true);
  assert.equal(Value.Check(DataNoticeTypeSchema, 'business_hours_unverified'), true);
  assert.equal(Value.Check(DataNoticeTypeSchema, 'poi_data_stale'), true);
  assert.equal(Value.Check(DataNoticeTypeSchema, 'other'), true);
  assert.equal(Value.Check(DataNoticeTypeSchema, 'unsupported_notice'), false);

  // 6. Time and negative amount validation, plus null optional fields
  const validItem = validPlan.days[0].items[0];
  assert.equal(Value.Check(TripItemSchema, validItem), true);
  // poiId: null, address: null, location: null, transportToNext: null are all valid
  assert.equal(
    Value.Check(TripItemSchema, {
      ...validItem,
      poiId: null,
      address: null,
      location: null,
      transportToNext: null
    }),
    true
  );
  assert.equal(Value.Check(TripItemSchema, { ...validItem, startTime: '9:00' }), false, 'Rejects non-padded time');
  assert.equal(Value.Check(TripItemSchema, { ...validItem, startTime: '24:00' }), false, 'Rejects hour >= 24');
  assert.equal(Value.Check(TripItemSchema, { ...validItem, endTime: '12:60' }), false, 'Rejects minute >= 60');
  assert.equal(Value.Check(TripItemSchema, { ...validItem, estimatedCostCny: -10 }), false, 'Rejects negative cost');

  // dataNotices validation with optional nulls
  assert.equal(
    Value.Check(DataNoticeSchema, {
      type: 'other',
      title: '出行提示',
      message: '天气多变请备雨具',
      affectedDates: null,
      itemClientIds: null
    }),
    true
  );

  // 7. Budget summary validation
  assert.equal(Value.Check(BudgetSummarySchema, validPlan.budget), true);
  assert.equal(Value.Check(BudgetSummarySchema, { ...validPlan.budget, totalEstimatedCny: -50 }), false);
  assert.equal(Value.Check(BudgetSummarySchema, { ...validPlan.budget, currency: 'USD' }), false);

  // 8. JSON Schema serializability
  const jsonSchemaStr = JSON.stringify(TripPlanSchema);
  assert.ok(jsonSchemaStr.length > 0);
  const parsedSchema = JSON.parse(jsonSchemaStr);
  assert.equal(parsedSchema.type, 'object');
  assert.ok(Array.isArray(parsedSchema.required));
  assert.ok(parsedSchema.required.includes('schemaVersion'));
  assert.ok(parsedSchema.required.includes('destination'));
  assert.ok(parsedSchema.required.includes('days'));
  assert.ok(parsedSchema.required.includes('budget'));
});

test('ParsedConstraintsSchema: validates constraint enums, arrays, times and rejects unknown properties', () => {
  assert.equal(Value.Check(DietaryRestrictionSchema, 'no_spicy'), true);
  assert.equal(Value.Check(DietaryRestrictionSchema, 'halal'), true);
  assert.equal(Value.Check(DietaryRestrictionSchema, 'vegetarian'), true);
  assert.equal(Value.Check(DietaryRestrictionSchema, 'no_seafood'), true);
  assert.equal(Value.Check(DietaryRestrictionSchema, 'light_diet'), true);
  assert.equal(Value.Check(DietaryRestrictionSchema, 'invalid_diet'), false);

  assert.equal(Value.Check(MobilityPreferenceSchema, 'less_walking'), true);
  assert.equal(Value.Check(MobilityPreferenceSchema, 'normal'), true);
  assert.equal(Value.Check(MobilityPreferenceSchema, 'hiking'), true);
  assert.equal(Value.Check(MobilityPreferenceSchema, 'elderly_friendly'), true);
  assert.equal(Value.Check(MobilityPreferenceSchema, 'child_friendly'), true);
  assert.equal(Value.Check(MobilityPreferenceSchema, 'invalid_mobility'), false);

  const validConstraints = {
    avoidCategories: ['shopping', 'entertainment'],
    dietaryRestrictions: ['no_spicy'],
    mobility: 'elderly_friendly',
    dailyStartTime: '09:30',
    dailyEndTime: '20:00',
    preferredInterests: ['culture', 'food'],
    specialNotes: ['父母腿脚不便']
  };

  assert.equal(Value.Check(ParsedConstraintsSchema, validConstraints), true);
  assert.equal(Value.Check(ParsedConstraintsSchema, { ...validConstraints, extraProp: 'bad' }), false);
  assert.equal(Value.Check(ParsedConstraintsSchema, { ...validConstraints, dailyStartTime: '9:30' }), false, 'Rejects unpadded time');
  assert.equal(Value.Check(ParsedConstraintsSchema, { ...validConstraints, mobility: 'extreme_sport' }), false);
});

test('Favorite schemas: validate SetFavoriteInput, SetFavoriteResponseData and ListTripsQuery favorite filter', () => {
  assert.equal(Value.Check(SetFavoriteInputSchema, { favorite: true }), true);
  assert.equal(Value.Check(SetFavoriteInputSchema, { favorite: false }), true);
  assert.equal(Value.Check(SetFavoriteInputSchema, { favorite: 'yes' }), false);
  assert.equal(Value.Check(SetFavoriteInputSchema, { favorite: true, extra: 1 }), false);

  assert.equal(Value.Check(SetFavoriteResponseDataSchema, { favorite: true }), true);
  assert.equal(Value.Check(SetFavoriteResponseDataSchema, { favorite: false }), true);
  assert.equal(Value.Check(SetFavoriteResponseDataSchema, {}), false);

  assert.equal(Value.Check(ListTripsQuerySchema, { favorite: true }), true);
  assert.equal(Value.Check(ListTripsQuerySchema, { favorite: 'true' }), true);
  assert.equal(Value.Check(ListTripsQuerySchema, { favorite: 'false' }), true);
});

test('Trip version & modification schemas: validate RegenerateDay, ReplaceItem and AdjustTrip inputs and responses', () => {
  assert.equal(Value.Check(RegenerateDayInputSchema, { dayIndex: 1 }), true);
  assert.equal(Value.Check(RegenerateDayInputSchema, { dayIndex: 1, expectedCurrentVersion: 2 }), true);
  assert.equal(Value.Check(RegenerateDayInputSchema, { dayIndex: 0 }), false, 'dayIndex must be >= 1');
  assert.equal(Value.Check(RegenerateDayInputSchema, { dayIndex: 1, extra: 'bad' }), false);

  assert.equal(Value.Check(ReplaceItemInputSchema, { dayIndex: 2, itemClientId: 'item-101' }), true);
  assert.equal(Value.Check(ReplaceItemInputSchema, { dayIndex: 2, itemClientId: 'item-101', preferenceOrRequirement: '想去博物馆' }), true);
  assert.equal(Value.Check(ReplaceItemInputSchema, { dayIndex: 0, itemClientId: 'item-101' }), false, 'dayIndex must be >= 1');
  assert.equal(Value.Check(ReplaceItemInputSchema, { dayIndex: 1, itemClientId: '' }), false, 'itemClientId cannot be empty');
  assert.equal(Value.Check(ReplaceItemInputSchema, { dayIndex: 1, itemClientId: 'item-1', extra: 1 }), false);

  assert.equal(Value.Check(AdjustTripInputSchema, { instruction: '第二天太累了，想轻松一点' }), true);
  assert.equal(Value.Check(AdjustTripInputSchema, { instruction: '减少步行', expectedCurrentVersion: 2, targetDayIndex: 2 }), true);
  assert.equal(Value.Check(AdjustTripInputSchema, { instruction: '' }), false, 'instruction must not be empty');
  assert.equal(Value.Check(AdjustTripInputSchema, { instruction: 'test', targetDayIndex: 0 }), false, 'targetDayIndex must be >= 1');

  assert.equal(Value.Check(RefreshWeatherInputSchema, {}), true);
  assert.equal(Value.Check(RefreshWeatherInputSchema, { expectedCurrentVersion: 2 }), true);
  assert.equal(Value.Check(RefreshWeatherInputSchema, { expectedCurrentVersion: 0 }), false, 'expectedCurrentVersion must be >= 1');
  assert.equal(Value.Check(RefreshWeatherInputSchema, { extra: 'forbidden' }), false);
});


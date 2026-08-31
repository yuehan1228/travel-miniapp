import assert from 'node:assert/strict';
import test from 'node:test';
import type { Poi } from '@travel-miniapp/schemas';
import {
  parseBusinessHoursRange,
  timeToMinutes,
  minutesToTime,
  validateTripBusinessRules,
  type ValidatableTripDay,
  type ValidatableTripItem
} from '../src/modules/trips/trip-business-validator.js';
import { adjustDaySchedule } from '../src/modules/trips/schedule-adjuster.js';
import type { WeatherConstraintEvaluation } from '../src/modules/weather/weather.rules.js';

function createDummyItem(override: Partial<ValidatableTripItem> = {}): ValidatableTripItem {
  return {
    clientId: override.clientId ?? 'item_001',
    type: override.type ?? 'attraction',
    poiId: override.poiId ?? 'poi_001',
    name: override.name ?? '测试景点',
    startTime: override.startTime ?? '09:00',
    endTime: override.endTime ?? '11:00',
    businessHours: override.businessHours ?? '09:00-18:00',
    transportToNext: override.transportToNext ?? {
      mode: 'public_transit',
      durationMinutes: 20,
      distanceMeters: 3000,
      source: 'route_provider'
    },
    ...override
  };
}

const dummyWhitelistPois: Poi[] = [
  {
    provider: 'amap',
    providerPoiId: 'poi_001',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '杜甫草堂',
    address: '草堂路28号',
    location: { latitude: 30.6603, longitude: 104.0289 },
    category: 'museum',
    description: null,
    businessHours: '09:00-18:00',
    rating: 4.7,
    images: [],
    tags: []
  },
  {
    provider: 'amap',
    providerPoiId: 'poi_002',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '武侯祠',
    address: '武侯祠大街231号',
    location: { latitude: 30.6454, longitude: 104.0504 },
    category: 'attraction',
    description: null,
    businessHours: '09:00-18:00',
    rating: 4.6,
    images: [],
    tags: []
  },
  {
    provider: 'amap',
    providerPoiId: 'poi_003',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '春熙路',
    address: '锦江区',
    location: { latitude: 30.6586, longitude: 104.0818 },
    category: 'shopping',
    description: null,
    businessHours: '全天开放',
    rating: 4.5,
    images: [],
    tags: []
  },
  {
    provider: 'amap',
    providerPoiId: 'poi_004',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '陈麻婆豆腐',
    address: '青羊区',
    location: { latitude: 30.6620, longitude: 104.0620 },
    category: 'food',
    description: null,
    businessHours: '11:00-21:00',
    rating: 4.4,
    images: [],
    tags: []
  }
];

// ==========================================
// 1. Time Utilities Tests
// ==========================================

test('time utilities: timeToMinutes and minutesToTime work bidirectionally', () => {
  assert.equal(timeToMinutes('09:30'), 570);
  assert.equal(timeToMinutes('00:00'), 0);
  assert.equal(timeToMinutes('23:59'), 1439);
  assert.equal(timeToMinutes('invalid'), -1);

  assert.equal(minutesToTime(570), '09:30');
  assert.equal(minutesToTime(0), '00:00');
  assert.equal(minutesToTime(1439), '23:59');

  const range = parseBusinessHoursRange('09:00-17:30');
  assert.ok(range);
  assert.equal(range.openMinutes, 540);
  assert.equal(range.closeMinutes, 1050);

  const range24h = parseBusinessHoursRange('全天开放');
  assert.ok(range24h);
  assert.equal(range24h.openMinutes, 0);
  assert.equal(range24h.closeMinutes, 1440);
});

// ==========================================
// 2. Business Validator Rule Checks
// ==========================================

test('validateTripBusinessRules: valid trip schedule passes with zero errors', () => {
  const days: ValidatableTripDay[] = [
    {
      date: '2026-09-01',
      dayIndex: 0,
      items: [
        createDummyItem({
          poiId: 'poi_001',
          name: '杜甫草堂',
          startTime: '09:00',
          endTime: '11:30',
          transportToNext: { mode: 'public_transit', durationMinutes: 20, distanceMeters: 3000, source: 'route_provider' }
        }),
        createDummyItem({
          poiId: 'poi_004',
          name: '陈麻婆豆腐',
          type: 'food',
          startTime: '12:00',
          endTime: '13:00',
          transportToNext: { mode: 'public_transit', durationMinutes: 25, distanceMeters: 4000, source: 'route_provider' }
        }),
        createDummyItem({
          poiId: 'poi_002',
          name: '武侯祠',
          startTime: '13:30',
          endTime: '16:00',
          transportToNext: null
        })
      ]
    }
  ];

  const result = validateTripBusinessRules(days, {
    pace: 'normal',
    allowedPois: dummyWhitelistPois
  });

  assert.equal(result.isValid, true);
  assert.equal(result.errors.length, 0);
});

test('validateTripBusinessRules: detects time order invalid and time overlap with stable path', () => {
  const days: ValidatableTripDay[] = [
    {
      date: '2026-09-01',
      dayIndex: 0,
      items: [
        // Error 1: startTime >= endTime (11:00 >= 10:00)
        createDummyItem({
          poiId: 'poi_001',
          startTime: '11:00',
          endTime: '10:00'
        }),
        // Error 2: starts at 09:30 before item 0 endTime (10:00) -> overlap
        createDummyItem({
          poiId: 'poi_002',
          startTime: '09:30',
          endTime: '12:00'
        })
      ]
    }
  ];

  const result = validateTripBusinessRules(days, { allowedPois: dummyWhitelistPois });

  assert.equal(result.isValid, false);
  const timeOrderErr = result.errors.find((e) => e.code === 'TIME_ORDER_INVALID');
  assert.ok(timeOrderErr);
  assert.equal(timeOrderErr.path, 'days[0].items[0].startTime');

  const overlapErr = result.errors.find((e) => e.code === 'TIME_OVERLAP');
  assert.ok(overlapErr);
  assert.equal(overlapErr.path, 'days[0].items[1].startTime');
});

test('validateTripBusinessRules: enforces pace capacity and latest end time (relaxed / elderly)', () => {
  // Relaxed pace with elderly constraints: max 3 attractions, latest end 20:00
  const days: ValidatableTripDay[] = [
    {
      date: '2026-09-01',
      dayIndex: 0,
      items: [
        createDummyItem({ poiId: 'poi_001', startTime: '09:00', endTime: '11:00' }),
        createDummyItem({ poiId: 'poi_002', startTime: '11:30', endTime: '13:30' }),
        createDummyItem({ poiId: 'poi_003', startTime: '14:00', endTime: '16:00' }),
        // 4th attraction exceeds relaxed limit (max 3)
        createDummyItem({ poiId: 'poi_004', type: 'attraction', startTime: '16:30', endTime: '18:30' }),
        // 5th item ends too late (20:30 > 20:00)
        createDummyItem({ poiId: 'poi_extra', type: 'food', startTime: '19:00', endTime: '20:30' })
      ]
    }
  ];

  const result = validateTripBusinessRules(days, {
    pace: 'relaxed',
    isElderlyOrChild: true
  });

  assert.equal(result.isValid, false);
  const overCapacityErr = result.errors.find((e) => e.code === 'OVER_CAPACITY');
  assert.ok(overCapacityErr);
  assert.equal(overCapacityErr.path, 'days[0]');

  const tooLateErr = result.errors.find((e) => e.code === 'DAY_ENDS_TOO_LATE');
  assert.ok(tooLateErr);
  assert.equal(tooLateErr.path, 'days[0].items[4].endTime');
});

test('validateTripBusinessRules: detects business hours conflicts, unknown POI and duplicates', () => {
  const days: ValidatableTripDay[] = [
    {
      date: '2026-09-01',
      dayIndex: 0,
      items: [
        // poi_001 businessHours: 09:00-18:00, but scheduled at 08:00
        createDummyItem({
          poiId: 'poi_001',
          startTime: '08:00',
          endTime: '10:00',
          businessHours: '09:00-18:00'
        }),
        // Unknown POI (not in whitelist)
        createDummyItem({
          poiId: 'poi_fake_unauthorized',
          startTime: '10:30',
          endTime: '12:00'
        }),
        // Duplicate poi_001
        createDummyItem({
          poiId: 'poi_001',
          startTime: '13:00',
          endTime: '15:00'
        })
      ]
    }
  ];

  const result = validateTripBusinessRules(days, {
    allowedPois: dummyWhitelistPois
  });

  assert.equal(result.isValid, false);

  const businessConflict = result.errors.find((e) => e.code === 'BUSINESS_HOURS_CONFLICT');
  assert.ok(businessConflict);
  assert.equal(businessConflict.path, 'days[0].items[0].businessHoursStatus');

  const unknownPoi = result.errors.find((e) => e.code === 'UNKNOWN_POI_REFERENCE');
  assert.ok(unknownPoi);
  assert.equal(unknownPoi.path, 'days[0].items[1].poiId');

  const duplicatePoi = result.errors.find((e) => e.code === 'DUPLICATE_POI');
  assert.ok(duplicatePoi);
  assert.equal(duplicatePoi.path, 'days[0].items[2].poiId');
});

// ==========================================
// 3. Schedule Adjuster Tests
// ==========================================

test('adjustDaySchedule: trims over-capacity items and re-chains overlapping schedule', () => {
  const badDay: ValidatableTripDay = {
    date: '2026-09-01',
    dayIndex: 0,
    items: [
      createDummyItem({ poiId: 'poi_001', name: '景点1', startTime: '10:00', endTime: '10:30' }),
      // Overlapping start
      createDummyItem({ poiId: 'poi_002', name: '景点2', startTime: '09:30', endTime: '11:00' }),
      createDummyItem({ poiId: 'poi_003', name: '景点3', startTime: '10:00', endTime: '12:00' }),
      // 4th and 5th attractions (exceeds relaxed limit of 3)
      createDummyItem({ poiId: 'poi_004', name: '景点4', startTime: '12:00', endTime: '14:00' }),
      createDummyItem({ poiId: 'poi_005', name: '景点5', startTime: '14:00', endTime: '16:00' })
    ]
  };

  const adjustResult = adjustDaySchedule(badDay, {
    pace: 'relaxed',
    isElderlyOrChild: true,
    defaultDayStartTime: '09:00'
  });

  assert.ok(adjustResult.adjustmentsMade.length > 0);
  assert.equal(adjustResult.removedItems.length, 2, 'Should remove 2 excess attractions to meet max 3');
  assert.equal(adjustResult.adjustedDay.items.length, 3);

  // Validate the adjusted day
  const reValidation = validateTripBusinessRules([adjustResult.adjustedDay], {
    pace: 'relaxed',
    isElderlyOrChild: true
  });

  assert.equal(reValidation.isValid, true, 'Adjusted schedule must satisfy business validation rules');
  assert.equal(reValidation.errors.length, 0);
});

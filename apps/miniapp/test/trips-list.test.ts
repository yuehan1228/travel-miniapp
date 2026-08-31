import assert from 'node:assert/strict';
import test from 'node:test';
import type { TripSummary } from '@travel-miniapp/schemas';
import { mergeTripItems } from '../src/services/trip.ts';

function createMockTrip(id: string, destination: string, status: TripSummary['status']): TripSummary {
  return {
    id,
    destinationName: destination,
    destinationAdcode: '510100',
    destinationCityCode: '028',
    destinationLocation: { latitude: 30.6548, longitude: 104.0812 },
    startDate: '2026-09-01',
    endDate: '2026-09-03',
    peopleCount: 2,
    departureCity: '成都市',
    budgetTotal: 2500,
    preferences: ['culture', 'food'],
    pace: 'normal',
    transportPreference: 'public_transit',
    additionalRequirements: null,
    status,
    currentVersion: 1,
    createdAt: '2026-08-31T10:00:00.000Z',
    updatedAt: '2026-08-31T10:00:00.000Z'
  };
}

test('mergeTripItems: appends non-duplicate items while preserving order', () => {
  const page1: TripSummary[] = [
    createMockTrip('trip-1', '成都市', 'ready'),
    createMockTrip('trip-2', '厦门市', 'generating'),
    createMockTrip('trip-3', '杭州市', 'draft')
  ];

  const page2: TripSummary[] = [
    createMockTrip('trip-3', '杭州市', 'draft'), // duplicate from page 1
    createMockTrip('trip-4', '西安市', 'ready'),
    createMockTrip('trip-5', '北京市', 'failed')
  ];

  const merged = mergeTripItems(page1, page2);

  assert.equal(merged.length, 5);
  assert.deepEqual(
    merged.map((t) => t.id),
    ['trip-1', 'trip-2', 'trip-3', 'trip-4', 'trip-5']
  );
  assert.equal(merged[1].status, 'generating');
  assert.equal(merged[4].status, 'failed');
});

test('mergeTripItems: handles empty incoming or existing arrays gracefully', () => {
  const list: TripSummary[] = [
    createMockTrip('trip-1', '成都市', 'ready')
  ];

  assert.deepEqual(mergeTripItems([], list), list);
  assert.deepEqual(mergeTripItems(list, []), list);
  assert.deepEqual(mergeTripItems([], []), []);
});

test('mergeTripItems: supports 4 distinct trip statuses correctly', () => {
  const allStatuses: TripSummary[] = [
    createMockTrip('t-ready', '成都市', 'ready'),
    createMockTrip('t-gen', '重庆市', 'generating'),
    createMockTrip('t-draft', '西安市', 'draft'),
    createMockTrip('t-failed', '南京市', 'failed'),
    createMockTrip('t-queued', '武汉市', 'queued')
  ];

  const merged = mergeTripItems([], allStatuses);
  assert.equal(merged.length, 5);
  assert.equal(merged.find((t) => t.id === 't-ready')?.status, 'ready');
  assert.equal(merged.find((t) => t.id === 't-gen')?.status, 'generating');
  assert.equal(merged.find((t) => t.id === 't-draft')?.status, 'draft');
  assert.equal(merged.find((t) => t.id === 't-failed')?.status, 'failed');
  assert.equal(merged.find((t) => t.id === 't-queued')?.status, 'queued');
});

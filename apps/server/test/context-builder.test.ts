import assert from 'node:assert/strict';
import test from 'node:test';
import type { Destination, Poi } from '@travel-miniapp/schemas';
import { buildTripGenerationContext, PROMPT_VERSION } from '../src/modules/ai/context-builder.js';
import type { MergedTripConstraints } from '../src/modules/ai/constraint-merge.js';

test('context-builder: builds clean whitelist context with sanitized candidates and constraints', () => {
  const destination: Destination = {
    name: '成都市',
    adcode: '510100',
    cityCode: '028',
    location: { latitude: 30.659, longitude: 104.065 }
  };

  const samplePoi: Poi = {
    provider: 'amap',
    providerPoiId: 'B00140TEST',
    cityAdcode: '510100',
    cityName: '成都市',
    name: '杜甫草堂',
    address: '青羊区草堂路28号',
    location: { latitude: 30.660, longitude: 104.028 },
    category: 'museum',
    description: '唐代诗人杜甫故居',
    businessHours: '09:00-18:00',
    rating: 4.6,
    images: [],
    tags: ['历史', '文化', '草堂']
  };

  const constraints: MergedTripConstraints = {
    destination: '成都市',
    startDate: '2026-09-10',
    endDate: '2026-09-12',
    peopleCount: 2,
    budget: 3000,
    preferences: ['culture', 'food'],
    pace: 'relaxed',
    transportPreference: 'public_transit',
    avoidCategories: ['entertainment'],
    dietaryRestrictions: ['no_spicy'],
    isElderlyOrChild: true,
    specialNotes: ['避免爬山']
  };

  const context = buildTripGenerationContext({
    destination,
    startDate: '2026-09-10',
    endDate: '2026-09-12',
    peopleCount: 2,
    budget: 3000,
    mergedConstraints: constraints,
    candidatePois: [samplePoi]
  });

  assert.equal(context.promptVersion, PROMPT_VERSION);
  assert.equal(context.destination.name, '成都市');
  assert.equal(context.tripWindow.totalDays, 3);
  assert.equal(context.constraints.pace, 'relaxed');
  assert.equal(context.constraints.isElderlyOrChild, true);
  assert.equal(context.allowedCandidatePois.length, 1);
  assert.equal(context.allowedCandidatePois[0].poiId, 'B00140TEST');
  assert.ok(context.allowedPoiIds.includes('B00140TEST'));
});

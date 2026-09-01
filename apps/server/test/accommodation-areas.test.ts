import assert from 'node:assert/strict';
import test from 'node:test';
import type { Destination, Poi } from '@travel-miniapp/schemas';
import { filterAndScoreFoodCandidates } from '../src/modules/pois/food-candidates.js';
import { generateAccommodationSuggestions } from '../src/modules/pois/accommodation-areas.js';

test('food-candidates: filters food POIs, applies dietary restrictions and scores accurately', () => {
  const destination: Destination = {
    name: '成都市',
    adcode: '510100',
    cityCode: '028',
    location: { latitude: 30.659, longitude: 104.065 }
  };

  const samplePois: Poi[] = [
    {
      provider: 'amap',
      providerPoiId: 'poi-food-1',
      cityAdcode: '510100',
      cityName: '成都市',
      name: '蜀九香火锅(百花店)',
      address: '百花西路1号',
      location: { latitude: 30.655, longitude: 104.045 },
      category: 'food',
      description: '正宗四川麻辣火锅',
      businessHours: '10:00-22:00',
      rating: 4.8,
      images: [],
      tags: ['火锅', '川菜', '麻辣']
    },
    {
      provider: 'amap',
      providerPoiId: 'poi-food-2',
      cityAdcode: '510100',
      cityName: '成都市',
      name: '一叶一世界藏茶蔬食界',
      address: '春熙路',
      location: { latitude: 30.657, longitude: 104.082 },
      category: 'food',
      description: '精致素食火锅与养生茶餐',
      businessHours: '11:00-21:00',
      rating: 4.7,
      images: [],
      tags: ['素食', '轻食', '养生']
    },
    {
      provider: 'amap',
      providerPoiId: 'poi-attraction-1',
      cityAdcode: '510100',
      cityName: '成都市',
      name: '武侯祠',
      address: '武侯祠大街231号',
      location: { latitude: 30.648, longitude: 104.048 },
      category: 'attraction',
      description: '三国圣地',
      businessHours: '08:30-18:00',
      rating: 4.7,
      images: [],
      tags: ['历史', '文化']
    }
  ];

  // 1. General search with food preferences
  const result1 = filterAndScoreFoodCandidates(samplePois, {
    preferences: ['food']
  });
  assert.equal(result1.hasNamedCandidates, true);
  assert.equal(result1.candidates.length, 2);
  assert.equal(result1.candidates[0].poi.name, '蜀九香火锅(百花店)');

  // 2. Search with vegetarian & noSpicy restrictions
  const result2 = filterAndScoreFoodCandidates(samplePois, {
    dietary: { noSpicy: true, vegetarian: true }
  });
  assert.equal(result2.hasNamedCandidates, true);
  assert.equal(result2.candidates[0].poi.name, '一叶一世界藏茶蔬食界');

  // 3. Fallback when no food POIs exist
  const result3 = filterAndScoreFoodCandidates([samplePois[2]], {
    targetAreaName: '春熙路'
  });
  assert.equal(result3.hasNamedCandidates, false);
  assert.ok(result3.fallbackSuggestion);
  assert.ok(result3.fallbackSuggestion.areaName.includes('春熙路'));
});

test('accommodation-areas: generates reasonable area suggestions without fake pricing', () => {
  const destination: Destination = {
    name: '成都市',
    adcode: '510100',
    cityCode: '028',
    location: { latitude: 30.659, longitude: 104.065 }
  };

  const topAttractions: Poi[] = [
    {
      provider: 'amap',
      providerPoiId: 'poi-attraction-1',
      cityAdcode: '510100',
      cityName: '成都市',
      name: '武侯祠',
      address: '武侯祠大街231号',
      location: { latitude: 30.648, longitude: 104.048 },
      category: 'attraction',
      description: '三国文化圣地',
      businessHours: '08:30-18:00',
      rating: 4.7,
      images: [],
      tags: ['历史']
    }
  ];

  const suggestions = generateAccommodationSuggestions({
    destination,
    topAttractions,
    budgetTotal: 6000,
    peopleCount: 2,
    daysCount: 3
  });

  assert.ok(suggestions.length >= 2);
  assert.ok(suggestions[0].areaName.includes('市中心') || suggestions[0].areaName.includes('商业区'));
  assert.equal(suggestions[0].budgetTier, 'luxury');
  assert.ok(suggestions[1].anchorPoi?.includes('武侯祠'));
});


import assert from 'node:assert/strict';
import test from 'node:test';
import type { Poi, UserPreference } from '@travel-miniapp/schemas';
import { filterCandidatePois } from '../src/modules/pois/candidate-filter.js';
import {
  scorePoi,
  rankAndSelectCandidates
} from '../src/modules/pois/candidate-score.js';
import type { WeatherConstraintEvaluation } from '../src/modules/weather/weather.rules.js';

function createDummyPoi(override: Partial<Poi> = {}): Poi {
  return {
    provider: 'amap',
    providerPoiId: override.providerPoiId ?? 'poi_001',
    cityAdcode: override.cityAdcode ?? '510100',
    cityName: override.cityName ?? '成都市',
    name: override.name ?? '测试景点',
    address: override.address ?? '测试路1号',
    location: override.location ?? { latitude: 30.57, longitude: 104.06 },
    category: override.category ?? 'attraction',
    description: override.description ?? null,
    businessHours: override.businessHours ?? '09:00-18:00',
    rating: override.rating !== undefined ? override.rating : 4.5,
    images: override.images ?? ['https://example.com/img.jpg'],
    tags: override.tags ?? ['景点']
  };
}

test('filterCandidatePois: eliminates blacklisted categories, closed POIs, and duplicates', () => {
  const rawList: Poi[] = [
    createDummyPoi({ providerPoiId: 'p1', name: '宽窄巷子', category: 'attraction' }),
    // Duplicate providerPoiId
    createDummyPoi({ providerPoiId: 'p1', name: '宽窄巷子重复', category: 'attraction' }),
    // Blacklisted keywords (gas station, toilet, etc.)
    createDummyPoi({ providerPoiId: 'p2', name: '人民公园公共厕所', tags: ['公厕'] }),
    createDummyPoi({ providerPoiId: 'p3', name: '中石化加油站', tags: ['加油站'] }),
    createDummyPoi({ providerPoiId: 'p4', name: '武侯汽修厂', tags: ['汽车维修'] }),
    // Closed / Out of business
    createDummyPoi({ providerPoiId: 'p5', name: '老旧茶馆（暂停营业）', tags: ['暂停营业'] }),
    createDummyPoi({ providerPoiId: 'p6', name: '已关闭景区', businessHours: '已关闭' }),
    // Invalid coordinates
    createDummyPoi({ providerPoiId: 'p7', name: '坐标非法地点', location: { latitude: 120, longitude: 104 } }),
    // Valid other POI
    createDummyPoi({ providerPoiId: 'p8', name: '成都大熊猫繁育研究基地', category: 'attraction', tags: ['大熊猫', '5A'] })
  ];

  const filtered = filterCandidatePois(rawList);
  assert.equal(filtered.length, 2);
  assert.equal(filtered[0].providerPoiId, 'p1');
  assert.equal(filtered[1].providerPoiId, 'p8');
});

test('scorePoi: does NOT treat missing rating as 0 score', () => {
  // POI with explicit 4.8 rating
  const ratedPoi = createDummyPoi({ providerPoiId: 'p_rated', rating: 4.8 });
  const ratedResult = scorePoi(ratedPoi);

  // POI with missing (null) rating
  const unratedPoi = createDummyPoi({ providerPoiId: 'p_unrated', rating: null });
  const unratedResult = scorePoi(unratedPoi);

  // Acceptance criteria: Missing rating gets neutral ~15.2 quality score, NOT 0
  assert.ok(unratedResult.scoreBreakdown.quality > 10, 'Missing rating must receive neutral positive score');
  assert.ok(unratedResult.totalScore > 50, 'Total score must not collapse due to missing rating');
  assert.ok(unratedResult.reasons.some((r) => r.includes('中性基准评分')));
});

test('scorePoi & rankAndSelectCandidates: reflects user preferences accurately', () => {
  const museumPoi = createDummyPoi({
    providerPoiId: 'poi_museum',
    name: '四川博物院',
    category: 'museum',
    tags: ['历史', '文化', '国家一级博物馆']
  });

  const foodPoi = createDummyPoi({
    providerPoiId: 'poi_food',
    name: '陈麻婆豆腐',
    category: 'food',
    tags: ['美食', '老字号', '川菜']
  });

  const parkPoi = createDummyPoi({
    providerPoiId: 'poi_park',
    name: '青羊宫',
    category: 'attraction',
    tags: ['道教', '古迹']
  });

  // Culture / History preference
  const culturePrefs: UserPreference[] = ['culture', 'history'];
  const scoreMuseum = scorePoi(museumPoi, { preferences: culturePrefs });
  const scoreFood = scorePoi(foodPoi, { preferences: culturePrefs });
  assert.ok(scoreMuseum.totalScore > scoreFood.totalScore, 'Museum must score higher than food for culture preference');

  // Food preference
  const foodPrefs: UserPreference[] = ['food'];
  const scoreFood2 = scorePoi(foodPoi, { preferences: foodPrefs });
  const scoreMuseum2 = scorePoi(museumPoi, { preferences: foodPrefs });
  assert.ok(scoreFood2.totalScore > scoreMuseum2.totalScore, 'Food must score higher than museum for food preference');
});

test('scorePoi: weather constraints boost indoor POIs during rain', () => {
  const indoorMuseum = createDummyPoi({
    providerPoiId: 'poi_indoor',
    name: '成都自然博物馆',
    category: 'museum',
    tags: ['室内', '展览']
  });

  const outdoorHiking = createDummyPoi({
    providerPoiId: 'poi_outdoor',
    name: '青城山后山徒步',
    category: 'park',
    tags: ['户外', '登山', '徒步']
  });

  const rainWeather: WeatherConstraintEvaluation[] = [
    {
      date: '2026-09-01',
      indoorRecommended: true,
      avoidMiddayOutdoor: false,
      tags: ['rain'],
      advice: ['雨天建议室内活动'],
      promptGuidance: '[雨天室内优先]'
    }
  ];

  const scoredIndoor = scorePoi(indoorMuseum, { weatherEvaluations: rainWeather });
  const scoredOutdoor = scorePoi(outdoorHiking, { weatherEvaluations: rainWeather });

  assert.ok(
    scoredIndoor.scoreBreakdown.weather > scoredOutdoor.scoreBreakdown.weather,
    'Indoor POI must get higher weather score during rain'
  );
  assert.ok(scoredIndoor.reasons.some((r) => r.includes('雨天')));
});

test('rankAndSelectCandidates: limits output to maxCandidates and provides deterministic tie-breaker', () => {
  const dummyList: Poi[] = [];
  for (let i = 1; i <= 50; i++) {
    const padded = String(i).padStart(3, '0');
    dummyList.push(
      createDummyPoi({
        providerPoiId: `poi_${padded}`,
        name: `景点_${padded}`,
        rating: 4.5,
        category: 'attraction'
      })
    );
  }

  // 1. Output count control (default 30)
  const ranked = rankAndSelectCandidates(dummyList, { maxCandidates: 30 });
  assert.equal(ranked.length, 30, 'Must truncate candidates to maxCandidates (30)');

  // 2. Deterministic sorting: reversed input order yields exact same ranked output
  const reversedList = [...dummyList].reverse();
  const rankedReversed = rankAndSelectCandidates(reversedList, { maxCandidates: 30 });

  assert.deepEqual(
    ranked.map((r) => r.poi.providerPoiId),
    rankedReversed.map((r) => r.poi.providerPoiId),
    'Order must be 100% deterministic regardless of input array order'
  );

  // 3. Reasons and breakdown must be present
  for (const item of ranked) {
    assert.ok(item.totalScore > 0);
    assert.ok(item.reasons.length > 0);
    assert.ok(item.scoreBreakdown.preference >= 0);
    assert.ok(item.scoreBreakdown.quality >= 0);
  }
});


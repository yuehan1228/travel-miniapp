import assert from 'node:assert/strict';
import test from 'node:test';
import type { Destination, Poi, PoiSearchInput } from '@travel-miniapp/schemas';
import { buildApp } from '../src/app.js';
import { signJwt } from '../src/modules/auth/jwt.js';
import { PoiRepository } from '../src/modules/pois/poi.repository.js';
import { PoiService } from '../src/modules/pois/poi.service.js';
import type { MapProvider } from '../src/providers/map/map-provider.js';
import type { Database } from '../src/db/client.js';
import type { NewPoiRecord, PoiRecord } from '../src/db/schema/pois.js';

const TEST_SECRET = 'poi_test_jwt_secret_32_bytes_long!!';
const TEST_USER_ID = '33333333-3333-3333-3333-333333333333';

function generateAuthHeader(userId = TEST_USER_ID): string {
  const { token } = signJwt({ sub: userId, openid: 'wx-poi-test' }, TEST_SECRET, 3600);
  return `Bearer ${token}`;
}

class InMemoryPoiRepository extends PoiRepository {
  public store = new Map<string, PoiRecord>();

  constructor() {
    super({} as any);
  }

  override async findFreshPois(
    cityAdcode: string,
    category?: string,
    now: Date = new Date(),
    limit = 50
  ): Promise<PoiRecord[]> {
    const results: PoiRecord[] = [];
    for (const record of this.store.values()) {
      if (record.cityAdcode === cityAdcode && record.expiresAt > now) {
        if (!category || record.category === category) {
          results.push(record);
        }
      }
    }
    return results.slice(0, limit);
  }

  override async findFreshPoisByKeyword(
    cityAdcode: string,
    keyword: string,
    category?: string,
    now: Date = new Date(),
    limit = 50
  ): Promise<PoiRecord[]> {
    const lowerKw = keyword.toLowerCase();
    const results: PoiRecord[] = [];
    for (const record of this.store.values()) {
      if (record.cityAdcode === cityAdcode && record.expiresAt > now) {
        const matchesName = record.name.toLowerCase().includes(lowerKw);
        const matchesAddress = record.address.toLowerCase().includes(lowerKw);
        if (matchesName || matchesAddress) {
          if (!category || record.category === category) {
            results.push(record);
          }
        }
      }
    }
    return results.slice(0, limit);
  }

  override async findFreshPoiById(
    provider: string,
    providerPoiId: string,
    now: Date = new Date()
  ): Promise<PoiRecord | null> {
    const key = `${provider}:${providerPoiId}`;
    const record = this.store.get(key);
    if (record && record.expiresAt > now) {
      return record;
    }
    return null;
  }

  override async upsertPois(records: NewPoiRecord[]): Promise<void> {
    for (const r of records) {
      const key = `${r.provider}:${r.providerPoiId}`;
      const existing = this.store.get(key);
      const updated: PoiRecord = {
        id: existing ? existing.id : `poi-${this.store.size + 1}`,
        provider: r.provider,
        providerPoiId: r.providerPoiId,
        cityAdcode: r.cityAdcode,
        cityName: r.cityName,
        name: r.name,
        address: r.address ?? '',
        latitude: r.latitude,
        longitude: r.longitude,
        category: r.category,
        description: r.description ?? null,
        businessHours: r.businessHours ?? null,
        rating: r.rating ?? null,
        images: r.images ?? [],
        tags: r.tags ?? [],
        rawPayload: r.rawPayload ?? null,
        fetchedAt: r.fetchedAt ?? new Date(),
        expiresAt: r.expiresAt,
        createdAt: existing ? existing.createdAt : new Date(),
        updatedAt: new Date()
      };
      this.store.set(key, updated);
    }
  }
}

class MockMapProvider implements MapProvider {
  public searchCallCount = 0;
  public normalizeCallCount = 0;

  async normalizeDestination(input: string): Promise<Destination> {
    this.normalizeCallCount++;
    if (input.includes('成都')) {
      return {
        name: '成都市',
        adcode: '510100',
        cityCode: '028',
        location: { latitude: 30.5728, longitude: 104.0668 }
      };
    }
    return {
      name: '北京市',
      adcode: '110100',
      cityCode: '010',
      location: { latitude: 39.9042, longitude: 116.4074 }
    };
  }

  async searchPois(input: PoiSearchInput): Promise<Poi[]> {
    this.searchCallCount++;
    return [
      {
        provider: 'amap',
        providerPoiId: `poi_${input.adcode}_001`,
        cityAdcode: input.adcode ?? '510100',
        cityName: input.destination ?? '成都市',
        name: input.adcode === '110100' ? '故宫博物院' : '锦里古街',
        address: '测试街道1号',
        location: { latitude: 30.6454, longitude: 104.0504 },
        category: 'attraction',
        description: '测试描述',
        businessHours: '09:00-18:00',
        rating: 4.8,
        images: ['https://example.com/test.jpg'],
        tags: ['古街', '美食']
      }
    ];
  }

  async getPoi(providerPoiId: string): Promise<Poi | null> {
    return {
      provider: 'amap',
      providerPoiId,
      cityAdcode: '510100',
      cityName: '成都市',
      name: '锦里古街',
      address: '武侯祠大街231号',
      location: { latitude: 30.6454, longitude: 104.0504 },
      category: 'attraction',
      description: '三国文化古街',
      businessHours: '全天开放',
      rating: 4.6,
      images: [],
      tags: ['古街']
    };
  }
}

function createTestApp(poiService: PoiService) {
  const mockDb: Database = {
    db: {} as any,
    isReady: async () => {},
    close: async () => {}
  };

  return buildApp({}, {
    database: mockDb,
    poiService,
    config: {
      jwtSecret: TEST_SECRET,
      jwtExpiresInSeconds: 3600
    }
  });
}

test('PoiRepository: deduplicates same providerPoiId and isolates different cities', async () => {
  const repo = new InMemoryPoiRepository();
  const now = new Date();
  const future = new Date(now.getTime() + 7 * 24 * 3600 * 1000);

  // 1. Insert Chengdu POI
  await repo.upsertPois([
    {
      provider: 'amap',
      providerPoiId: 'B001',
      cityAdcode: '510100',
      cityName: '成都市',
      name: '宽窄巷子',
      address: '金河路口',
      latitude: '30.663500',
      longitude: '104.052800',
      category: 'attraction',
      rating: '4.5',
      images: [],
      tags: ['古街'],
      expiresAt: future
    }
  ]);

  // 2. Insert Beijing POI
  await repo.upsertPois([
    {
      provider: 'amap',
      providerPoiId: 'B002',
      cityAdcode: '110100',
      cityName: '北京市',
      name: '颐和园',
      address: '新建宫门路19号',
      latitude: '39.999900',
      longitude: '116.275500',
      category: 'attraction',
      rating: '4.9',
      images: [],
      tags: ['皇家园林'],
      expiresAt: future
    }
  ]);

  // Acceptance check: Different cities/adcodes are isolated
  const chengduPois = await repo.findFreshPois('510100');
  assert.equal(chengduPois.length, 1);
  assert.equal(chengduPois[0].name, '宽窄巷子');

  const beijingPois = await repo.findFreshPois('110100');
  assert.equal(beijingPois.length, 1);
  assert.equal(beijingPois[0].name, '颐和园');

  // Acceptance check: Upserting same (provider, providerPoiId) updates record and DOES NOT duplicate
  await repo.upsertPois([
    {
      provider: 'amap',
      providerPoiId: 'B001',
      cityAdcode: '510100',
      cityName: '成都市',
      name: '宽窄巷子（更新名）',
      address: '金河路口更新',
      latitude: '30.663500',
      longitude: '104.052800',
      category: 'attraction',
      rating: '4.7',
      images: ['https://example.com/kz.jpg'],
      tags: ['历史古街'],
      expiresAt: future
    }
  ]);

  const afterUpdate = await repo.findFreshPois('510100');
  assert.equal(afterUpdate.length, 1, 'Same POI must not be duplicated');
  assert.equal(afterUpdate[0].name, '宽窄巷子（更新名）');
  assert.equal(afterUpdate[0].rating, '4.7');
  assert.deepEqual(afterUpdate[0].images, ['https://example.com/kz.jpg']);
});

test('PoiService (Cache-Aside): cache hit does NOT invoke MapProvider', async () => {
  const repo = new InMemoryPoiRepository();
  const mockProvider = new MockMapProvider();
  const service = new PoiService(mockProvider, repo);

  // 1. First call: Cache miss -> calls provider
  const res1 = await service.searchPois({ destination: '成都市' });
  assert.equal(res1.length, 1);
  assert.equal(mockProvider.searchCallCount, 1);
  assert.equal(mockProvider.normalizeCallCount, 1);

  // 2. Second call: Cache hit -> DOES NOT call provider
  const res2 = await service.searchPois({ destination: '成都市' });
  assert.equal(res2.length, 1);
  assert.equal(res2[0].name, '锦里古街');
  assert.equal(mockProvider.searchCallCount, 1, 'Provider call count must remain 1 on cache hit');

  // 3. Force refresh: Bypasses cache -> calls provider again
  const res3 = await service.searchPois({ destination: '成都市' }, true);
  assert.equal(res3.length, 1);
  assert.equal(mockProvider.searchCallCount, 2, 'Provider call count must increment on forceRefresh');
});

test('GET /api/v1/pois/search: enforces authentication and returns POI response envelope', async () => {
  const repo = new InMemoryPoiRepository();
  const mockProvider = new MockMapProvider();
  const service = new PoiService(mockProvider, repo);
  const app = createTestApp(service);

  // 1. Unauthorized request
  const unauthRes = await app.inject({
    method: 'GET',
    url: '/api/v1/pois/search?destination=成都市'
  });
  assert.equal(unauthRes.statusCode, 401);
  assert.equal(unauthRes.json().error.code, 'UNAUTHORIZED');

  // 2. Missing destination and adcode -> 400
  const invalidRes = await app.inject({
    method: 'GET',
    url: '/api/v1/pois/search',
    headers: { authorization: generateAuthHeader() }
  });
  assert.equal(invalidRes.statusCode, 400);

  // 3. Success search
  const successRes = await app.inject({
    method: 'GET',
    url: '/api/v1/pois/search?destination=成都市',
    headers: { authorization: generateAuthHeader() }
  });
  assert.equal(successRes.statusCode, 200);
  const body = successRes.json();
  assert.ok(body.requestId);
  assert.ok(Array.isArray(body.data.items));
  assert.equal(body.data.items.length, 1);
  assert.equal(body.data.items[0].name, '锦里古街');
  assert.equal(body.data.items[0].category, 'attraction');
});


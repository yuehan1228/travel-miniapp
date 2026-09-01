import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import {
  DestinationSchema,
  PoiSchema,
  Value
} from '@travel-miniapp/schemas';
import { AppError } from '../src/errors.js';
import {
  AMapProvider,
  parseAmapLocation
} from '../src/providers/map/amap.provider.js';
import {
  mapAmapTypeCodeToCategory,
  getAmapTypesForCategory
} from '../src/providers/map/amap.categories.js';

test('parseAmapLocation: parses lon,lat correctly and validates boundaries', () => {
  const loc = parseAmapLocation('104.066541,30.572269');
  assert.equal(loc.longitude, 104.066541);
  assert.equal(loc.latitude, 30.572269);

  // Invalid formats and boundary violations
  assert.throws(
    () => parseAmapLocation(''),
    (err: any) => err instanceof AppError && err.code === 'VALIDATION_ERROR'
  );
  assert.throws(
    () => parseAmapLocation('invalid'),
    (err: any) => err instanceof AppError && err.code === 'VALIDATION_ERROR'
  );
  assert.throws(
    () => parseAmapLocation('104.06,99.99'),
    (err: any) => err instanceof AppError && err.code === 'VALIDATION_ERROR'
  ); // latitude > 90
  assert.throws(
    () => parseAmapLocation('-190.00,30.00'),
    (err: any) => err instanceof AppError && err.code === 'VALIDATION_ERROR'
  ); // longitude < -180
});

test('mapAmapTypeCodeToCategory: maps codes and keywords to controlled categories', () => {
  assert.equal(mapAmapTypeCodeToCategory('110200'), 'museum');
  assert.equal(mapAmapTypeCodeToCategory('110100'), 'park');
  assert.equal(mapAmapTypeCodeToCategory('110000'), 'attraction');
  assert.equal(mapAmapTypeCodeToCategory('050100'), 'food');
  assert.equal(mapAmapTypeCodeToCategory('060100'), 'shopping');
  assert.equal(mapAmapTypeCodeToCategory('080100'), 'entertainment');
  assert.equal(mapAmapTypeCodeToCategory('150100'), 'transport_hub');
  assert.equal(mapAmapTypeCodeToCategory('190100'), 'landmark');
  assert.equal(mapAmapTypeCodeToCategory(undefined, '成都市博物馆'), 'museum');
  assert.equal(mapAmapTypeCodeToCategory(undefined, '人民公园'), 'park');
  assert.equal(mapAmapTypeCodeToCategory('999999'), 'other');

  assert.equal(getAmapTypesForCategory('museum'), '110200');
  assert.equal(getAmapTypesForCategory('food'), '050000');
});

test('AMapProvider.normalizeDestination: standardizes city destination', async () => {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url!, `http://${req.headers.host}`);
    const address = url.searchParams.get('address');

    if (address === '成都市' || address === '成都') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: '1',
          info: 'OK',
          infocode: '10000',
          count: '1',
          geocodes: [
            {
              formatted_address: '四川省成都市',
              country: '中国',
              province: '四川省',
              citycode: '028',
              city: '成都市',
              district: [],
              adcode: '510100',
              location: '104.066541,30.572269',
              level: '市'
            }
          ]
        })
      );
      return;
    }

    if (address === 'unknown_place_xyz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: '1',
          info: 'OK',
          infocode: '10000',
          count: '0',
          geocodes: []
        })
      );
      return;
    }

    res.writeHead(400);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  const provider = new AMapProvider({
    apiKey: 'test_key',
    apiHost: `http://127.0.0.1:${port}`
  });

  try {
    const dest = await provider.normalizeDestination('成都');
    assert.ok(Value.Check(DestinationSchema, dest));
    assert.equal(dest.name, '四川省成都市');
    assert.equal(dest.adcode, '510100');
    assert.equal(dest.cityCode, '028');
    assert.equal(dest.location.latitude, 30.572269);
    assert.equal(dest.location.longitude, 104.066541);

    // 404 when geocodes is empty
    await assert.rejects(
      async () => provider.normalizeDestination('unknown_place_xyz'),
      (err: any) => err instanceof AppError && err.code === 'CITY_NOT_FOUND' && err.statusCode === 404
    );

    // 400 on empty destination
    await assert.rejects(
      async () => provider.normalizeDestination('  '),
      (err: any) => err instanceof AppError && err.code === 'VALIDATION_ERROR' && err.statusCode === 400
    );
  } finally {
    server.close();
  }
});

test('AMapProvider.searchPois: parses POIs, handles type mapping and does NOT fake missing data', async () => {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url!, `http://${req.headers.host}`);
    const city = url.searchParams.get('city');

    if (city === '510100') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: '1',
          count: '2',
          info: 'OK',
          infocode: '10000',
          pois: [
            {
              id: 'B00140W123',
              name: '杜甫草堂博物馆',
              type: '风景名胜;风景名胜;博物馆',
              typecode: '110200',
              address: '草堂路28号',
              location: '104.028900,30.660300',
              adcode: '510105',
              cityname: '成都市',
              biz_ext: {
                rating: '4.7',
                open_time: '09:00-18:00'
              },
              photos: [
                { url: 'https://example.com/dfct.jpg' }
              ]
            },
            {
              id: 'B00140W456',
              name: '人民公园小茶馆',
              type: '餐饮服务;茶艺馆',
              typecode: '050500',
              address: '祠堂街9号',
              location: '104.058900,30.658300',
              adcode: '510105',
              cityname: '成都市',
              // Missing rating, missing photos, biz_ext is empty array drift
              biz_ext: [],
              photos: []
            }
          ]
        })
      );
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: '1', count: '0', info: 'OK', infocode: '10000', pois: [] }));
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  const provider = new AMapProvider({
    apiKey: 'test_key',
    apiHost: `http://127.0.0.1:${port}`
  });

  try {
    const pois = await provider.searchPois({ adcode: '510100', pageSize: 20 });
    assert.equal(pois.length, 2);

    // POI 1: with rating and photo
    const p1 = pois[0];
    assert.ok(Value.Check(PoiSchema, p1));
    assert.equal(p1.provider, 'amap');
    assert.equal(p1.providerPoiId, 'B00140W123');
    assert.equal(p1.name, '杜甫草堂博物馆');
    assert.equal(p1.category, 'museum');
    assert.equal(p1.rating, 4.7);
    assert.equal(p1.businessHours, '09:00-18:00');
    assert.deepEqual(p1.images, ['https://example.com/dfct.jpg']);
    assert.ok(p1.tags.includes('博物馆'));

    // POI 2: missing rating and photos -> MUST be null and []
    const p2 = pois[1];
    assert.ok(Value.Check(PoiSchema, p2));
    assert.equal(p2.providerPoiId, 'B00140W456');
    assert.equal(p2.category, 'food');
    assert.equal(p2.rating, null, 'Must NOT fake missing rating');
    assert.deepEqual(p2.images, [], 'Must NOT fake missing images');
    assert.equal(p2.businessHours, null);
  } finally {
    server.close();
  }
});

test('AMapProvider.searchPois: guarantees keywords or types is never empty and clamps pageSize <= 25', async () => {
  let capturedUrl: URL | null = null;
  const server = http.createServer((req, res) => {
    capturedUrl = new URL(req.url!, `http://${req.headers.host}`);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: '1', count: '0', info: 'OK', infocode: '10000', pois: [] }));
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  const provider = new AMapProvider({
    apiKey: 'test_key',
    apiHost: `http://127.0.0.1:${port}`
  });

  try {
    // 1. Neither keyword nor category provided -> MUST inject fallback types and clamp offset to 25
    await provider.searchPois({ destination: '成都市', adcode: '510100', pageSize: 50 });
    assert.ok(capturedUrl);
    const url1 = capturedUrl as URL;
    assert.equal(url1.searchParams.get('city'), '510100');
    assert.equal(url1.searchParams.get('offset'), '25', 'Must clamp pageSize > 25 to 25');
    assert.ok(url1.searchParams.get('types'), 'Must set fallback types when keyword and category are absent');
    assert.ok(url1.searchParams.get('types')?.includes('110000'));

    // 2. Keyword provided -> MUST set keywords
    await provider.searchPois({ destination: '成都市', keyword: '大熊猫基地', pageSize: 15 });
    const url2 = capturedUrl as URL;
    assert.equal(url2.searchParams.get('keywords'), '大熊猫基地');
    assert.equal(url2.searchParams.get('offset'), '15');

    // 3. Category provided -> MUST set corresponding types
    await provider.searchPois({ destination: '成都市', category: 'food', pageSize: 20 });
    const url3 = capturedUrl as URL;
    assert.equal(url3.searchParams.get('types'), '050000');
  } finally {
    server.close();
  }
});

test('AMapProvider.getPoi: fetches details and returns null when not found', async () => {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url!, `http://${req.headers.host}`);
    const id = url.searchParams.get('id');

    if (id === 'B00140W123') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: '1',
          count: '1',
          info: 'OK',
          infocode: '10000',
          pois: [
            {
              id: 'B00140W123',
              name: '杜甫草堂博物馆',
              type: '风景名胜;风景名胜;博物馆',
              typecode: '110200',
              address: '草堂路28号',
              location: '104.028900,30.660300',
              adcode: '510105',
              cityname: '成都市',
              biz_ext: { rating: '4.7', open_time: '09:00-18:00' },
              photos: [{ url: 'https://example.com/dfct.jpg' }]
            }
          ]
        })
      );
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: '1', count: '0', info: 'OK', infocode: '10000', pois: [] }));
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  const provider = new AMapProvider({
    apiKey: 'test_key',
    apiHost: `http://127.0.0.1:${port}`
  });

  try {
    const poi = await provider.getPoi('B00140W123');
    assert.ok(poi);
    assert.equal(poi.name, '杜甫草堂博物馆');
    assert.equal(poi.category, 'museum');

    const notFound = await provider.getPoi('NON_EXISTENT_ID');
    assert.equal(notFound, null);
  } finally {
    server.close();
  }
});

test('AMapProvider: maps errors and quota exceeded correctly', async () => {
  let responseMode = 'quota';

  const server = http.createServer((req, res) => {
    if (responseMode === 'quota') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: '0',
          info: 'DAILY_QUERY_OVER_LIMIT',
          infocode: '10003'
        })
      );
      return;
    }

    if (responseMode === 'invalid_key') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: '0',
          info: 'INVALID_USER_KEY',
          infocode: '10001'
        })
      );
      return;
    }

    if (responseMode === 'http_500') {
      res.writeHead(500);
      res.end();
      return;
    }
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  const provider = new AMapProvider({
    apiKey: 'test_key',
    apiHost: `http://127.0.0.1:${port}`
  });

  try {
    // 1. Quota exceeded -> 429 PROVIDER_QUOTA_EXCEEDED
    responseMode = 'quota';
    await assert.rejects(
      async () => provider.normalizeDestination('成都'),
      (err: any) => err instanceof AppError && err.code === 'PROVIDER_QUOTA_EXCEEDED' && err.statusCode === 429
    );

    // 2. Invalid Key -> 502 UNAUTHORIZED
    responseMode = 'invalid_key';
    await assert.rejects(
      async () => provider.normalizeDestination('成都'),
      (err: any) => err instanceof AppError && err.code === 'UNAUTHORIZED' && err.statusCode === 502
    );

    // 3. HTTP 500 -> 503 PROVIDER_ERROR
    responseMode = 'http_500';
    await assert.rejects(
      async () => provider.normalizeDestination('成都'),
      (err: any) => err instanceof AppError && err.code === 'PROVIDER_ERROR' && err.statusCode === 503
    );
  } finally {
    server.close();
  }
});


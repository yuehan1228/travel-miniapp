import assert from 'node:assert/strict';
import test from 'node:test';
import Taro from '@tarojs/taro';
import { isValidCoordinate, openMapLocation } from '../src/services/map.ts';

test('isValidCoordinate: correctly validates geographic coordinates', () => {
  // Valid coordinates
  assert.equal(isValidCoordinate({ latitude: 30.6598, longitude: 104.0633 }), true);
  assert.equal(isValidCoordinate({ latitude: 39.9042, longitude: 116.4074 }), true);
  assert.equal(isValidCoordinate({ latitude: -33.8688, longitude: 151.2093 }), true);
  assert.equal(isValidCoordinate({ latitude: 90, longitude: 180 }), true);
  assert.equal(isValidCoordinate({ latitude: -90, longitude: -180 }), true);

  // Invalid coordinates
  assert.equal(isValidCoordinate(null), false);
  assert.equal(isValidCoordinate(undefined), false);
  assert.equal(isValidCoordinate({ latitude: 0, longitude: 0 }), false); // (0,0) placeholder
  assert.equal(isValidCoordinate({ latitude: 90.0001, longitude: 104.0 }), false);
  assert.equal(isValidCoordinate({ latitude: -90.1, longitude: 104.0 }), false);
  assert.equal(isValidCoordinate({ latitude: 30.0, longitude: 180.1 }), false);
  assert.equal(isValidCoordinate({ latitude: 30.0, longitude: -180.1 }), false);
  assert.equal(isValidCoordinate({ latitude: Number.NaN, longitude: 104.0 }), false);
  assert.equal(isValidCoordinate({ latitude: 30.0, longitude: Number.POSITIVE_INFINITY }), false);
  assert.equal(isValidCoordinate({} as any), false);
});

test('openMapLocation: validates coordinates and passes correct latitude/longitude order to Taro.openLocation', async () => {
  let openLocationCalledWith: any = null;

  // Mock Taro.openLocation
  (Taro as any).openLocation = async (params: any) => {
    openLocationCalledWith = params;
    return { errMsg: 'openLocation:ok' };
  };

  // Valid invocation
  const result = await openMapLocation({
    latitude: 30.6586,
    longitude: 104.0648,
    name: '天府广场',
    address: '成都市青羊区人民南路一段',
    scale: 16
  });

  assert.equal(result, true);
  assert.ok(openLocationCalledWith);
  // Verify latitude and longitude parameter order and values
  assert.equal(openLocationCalledWith.latitude, 30.6586);
  assert.equal(openLocationCalledWith.longitude, 104.0648);
  assert.equal(openLocationCalledWith.name, '天府广场');
  assert.equal(openLocationCalledWith.address, '成都市青羊区人民南路一段');
  assert.equal(openLocationCalledWith.scale, 16);
});

test('openMapLocation: rejects invalid coordinates without calling Taro.openLocation', async () => {
  let openLocationCalled = false;
  (Taro as any).openLocation = async () => {
    openLocationCalled = true;
  };

  await assert.rejects(
    async () => {
      await openMapLocation({
        latitude: 999, // invalid latitude
        longitude: 104.0648,
        name: '未知地点'
      });
    },
    {
      message: '暂无有效地理坐标，无法发起导航'
    }
  );

  assert.equal(openLocationCalled, false);
});

test('openMapLocation: handles platform openLocation failure gracefully', async () => {
  (Taro as any).openLocation = async () => {
    throw new Error('system permission denied');
  };

  await assert.rejects(
    async () => {
      await openMapLocation({
        latitude: 30.6586,
        longitude: 104.0648,
        name: '天府广场'
      });
    },
    (err: any) => {
      assert.match(err.message, /打开地图导航失败/);
      return true;
    }
  );
});


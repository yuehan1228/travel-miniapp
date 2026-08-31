import assert from 'node:assert/strict';
import test from 'node:test';
import { Value } from '@sinclair/typebox/value';
import { WechatLoginInputSchema, WechatLoginResponseDataSchema } from './auth.js';
import { GeoPointSchema } from './common.js';
import { CreateTripInputSchema } from './trip-input.js';

test('shared schemas reject invalid enums and extra properties', () => {
  assert.equal(Value.Check(GeoPointSchema, { latitude: 31.2, longitude: 121.5 }), true);
  assert.equal(Value.Check(GeoPointSchema, { latitude: 31.2, longitude: 121.5, city: 'Shanghai' }), false);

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
});

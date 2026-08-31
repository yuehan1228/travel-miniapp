(globalThis as any).ENABLE_INNER_HTML = false;
(globalThis as any).ENABLE_ADJACENT_HTML = false;
(globalThis as any).ENABLE_SIZE_APIS = false;
(globalThis as any).ENABLE_TEMPLATE_CONTENT = false;
(globalThis as any).ENABLE_CLONE_NODE = false;
(globalThis as any).ENABLE_CONTAINS = false;
(globalThis as any).ENABLE_MUTATION_OBSERVER = false;

import assert from 'node:assert/strict';
import test from 'node:test';
import { CreateTripInputSchema, Value } from '@travel-miniapp/schemas';
import {
  getDefaultFormData,
  validateTripForm,
  type TripFormData
} from '../src/pages/index/validator.ts';

const FIXED_TODAY = '2026-09-01';

function createValidForm(overrides?: Partial<TripFormData>): TripFormData {
  return {
    destination: '成都市',
    startDate: '2026-09-01',
    endDate: '2026-09-03',
    peopleCount: 2,
    preferences: ['food', 'culture'],
    pace: 'normal',
    transportPreference: 'public_transit',
    departureCity: '北京市',
    budget: '5000',
    additionalRequirements: '少爬山',
    ...overrides
  };
}

test('validator: valid full form produces conforming DTO', () => {
  const form = createValidForm();
  const res = validateTripForm(form, FIXED_TODAY);

  assert.equal(res.isValid, true);
  assert.deepEqual(res.errors, {});
  assert.ok(res.dto);
  assert.equal(res.dto.destination, '成都市');
  assert.equal(res.dto.startDate, '2026-09-01');
  assert.equal(res.dto.endDate, '2026-09-03');
  assert.equal(res.dto.peopleCount, 2);
  assert.deepEqual(res.dto.preferences, ['food', 'culture']);
  assert.equal(res.dto.pace, 'normal');
  assert.equal(res.dto.transportPreference, 'public_transit');
  assert.equal(res.dto.departureCity, '北京市');
  assert.equal(res.dto.budget, 5000);
  assert.equal(res.dto.additionalRequirements, '少爬山');

  // Verify DTO conforms to schema
  assert.equal(Value.Check(CreateTripInputSchema, res.dto), true);
});

test('validator: default minimal valid form produces conforming DTO without optional fields', () => {
  const form = {
    ...getDefaultFormData(),
    destination: '厦门市',
    startDate: '2026-09-05',
    endDate: '2026-09-05'
  };

  const res = validateTripForm(form, FIXED_TODAY);
  assert.equal(res.isValid, true);
  assert.ok(res.dto);
  assert.equal(res.dto.destination, '厦门市');
  assert.equal(res.dto.departureCity, undefined);
  assert.equal(res.dto.budget, undefined);
  assert.equal(res.dto.additionalRequirements, undefined);

  assert.equal(Value.Check(CreateTripInputSchema, res.dto), true);
});

test('validator: destination validation rules', () => {
  // Empty destination
  const emptyRes = validateTripForm(createValidForm({ destination: '   ' }), FIXED_TODAY);
  assert.equal(emptyRes.isValid, false);
  assert.equal(emptyRes.errors.destination, '请输入目的地');

  // Exceeding 50 chars
  const longDest = 'a'.repeat(51);
  const longRes = validateTripForm(createValidForm({ destination: longDest }), FIXED_TODAY);
  assert.equal(longRes.isValid, false);
  assert.equal(longRes.errors.destination, '目的地不能超过50个字');
});

test('validator: date validation rules and 10 days limit', () => {
  // Start date in past
  const pastRes = validateTripForm(
    createValidForm({ startDate: '2026-08-31', endDate: '2026-09-02' }),
    FIXED_TODAY
  );
  assert.equal(pastRes.isValid, false);
  assert.equal(pastRes.errors.startDate, '出发日期不能早于今天');

  // End date earlier than start date
  const orderRes = validateTripForm(
    createValidForm({ startDate: '2026-09-05', endDate: '2026-09-04' }),
    FIXED_TODAY
  );
  assert.equal(orderRes.isValid, false);
  assert.equal(orderRes.errors.endDate, '结束日期不能早于出发日期');

  // Exact 10 days duration (Sept 1 to Sept 10 is 10 days) -> VALID
  const tenDaysRes = validateTripForm(
    createValidForm({ startDate: '2026-09-01', endDate: '2026-09-10' }),
    FIXED_TODAY
  );
  assert.equal(tenDaysRes.isValid, true);

  // 11 days duration (Sept 1 to Sept 11 is 11 days) -> INVALID
  const elevenDaysRes = validateTripForm(
    createValidForm({ startDate: '2026-09-01', endDate: '2026-09-11' }),
    FIXED_TODAY
  );
  assert.equal(elevenDaysRes.isValid, false);
  assert.equal(elevenDaysRes.errors.endDate, '行程最多支持10天');
});

test('validator: people count validation rules', () => {
  // Zero people
  const zeroRes = validateTripForm(createValidForm({ peopleCount: 0 }), FIXED_TODAY);
  assert.equal(zeroRes.isValid, false);
  assert.equal(zeroRes.errors.peopleCount, '出行人数必须在1至20人之间');

  // 21 people
  const overRes = validateTripForm(createValidForm({ peopleCount: 21 }), FIXED_TODAY);
  assert.equal(overRes.isValid, false);
  assert.equal(overRes.errors.peopleCount, '出行人数必须在1至20人之间');

  // Decimal
  const floatRes = validateTripForm(createValidForm({ peopleCount: 2.5 as any }), FIXED_TODAY);
  assert.equal(floatRes.isValid, false);
  assert.equal(floatRes.errors.peopleCount, '出行人数必须在1至20人之间');
});

test('validator: budget and text length validation rules', () => {
  // Invalid budget string
  const nanBudget = validateTripForm(createValidForm({ budget: 'abc' }), FIXED_TODAY);
  assert.equal(nanBudget.isValid, false);
  assert.equal(nanBudget.errors.budget, '预算需在0至100万元之间，最多保留两位小数');

  // Budget with 3 decimals
  const threeDecBudget = validateTripForm(createValidForm({ budget: '100.555' }), FIXED_TODAY);
  assert.equal(threeDecBudget.isValid, false);
  assert.equal(threeDecBudget.errors.budget, '预算需在0至100万元之间，最多保留两位小数');

  // Budget exceeding 1,000,000
  const overBudget = validateTripForm(createValidForm({ budget: '1000001' }), FIXED_TODAY);
  assert.equal(overBudget.isValid, false);
  assert.equal(overBudget.errors.budget, '预算需在0至100万元之间，最多保留两位小数');

  // Negative budget
  const negBudget = validateTripForm(createValidForm({ budget: '-50' }), FIXED_TODAY);
  assert.equal(negBudget.isValid, false);
  assert.equal(negBudget.errors.budget, '预算需在0至100万元之间，最多保留两位小数');

  // Valid budget with 2 decimals
  const validBudget = validateTripForm(createValidForm({ budget: '4999.99' }), FIXED_TODAY);
  assert.equal(validBudget.isValid, true);
  assert.equal(validBudget.dto?.budget, 4999.99);

  // Departure city > 50 chars
  const longDepCity = validateTripForm(createValidForm({ departureCity: 'c'.repeat(51) }), FIXED_TODAY);
  assert.equal(longDepCity.isValid, false);
  assert.equal(longDepCity.errors.departureCity, '出发城市不能超过50个字');

  // Additional requirements > 500 chars
  const longReq = validateTripForm(createValidForm({ additionalRequirements: 'r'.repeat(501) }), FIXED_TODAY);
  assert.equal(longReq.isValid, false);
  assert.equal(longReq.errors.additionalRequirements, '补充要求不能超过500字');
});

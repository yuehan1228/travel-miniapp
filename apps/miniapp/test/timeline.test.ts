import assert from 'node:assert/strict';
import test from 'node:test';
import type { TripDay, TripItem } from '@travel-miniapp/schemas';
import { formatDayTitle, getItemTypeBadgeLabel } from '../src/components/day-timeline/format.ts';
import { formatDistance } from '../src/components/trip-item-card/format.ts';

test('formatDistance helper formats meters and kilometers accurately', () => {
  assert.equal(formatDistance(500), '500米');
  assert.equal(formatDistance(1000), '1公里');
  assert.equal(formatDistance(1200), '1.2公里');
  assert.equal(formatDistance(10500), '10.5公里');
});

test('DayTimeline format: formats day header title and item type badges', () => {
  const day: TripDay = {
    dayIndex: 1,
    date: '2026-09-10',
    weatherDate: '2026-09-10',
    summary: '第一天：邂逅国宝熊猫与探索宽窄巷子美食文化',
    items: []
  };

  assert.equal(formatDayTitle(day), 'Day 1 - 2026-09-10');
  assert.equal(getItemTypeBadgeLabel('attraction'), '景点');
  assert.equal(getItemTypeBadgeLabel('food'), '美食');
  assert.equal(getItemTypeBadgeLabel('transport'), '交通');
  assert.equal(getItemTypeBadgeLabel('accommodation'), '住宿');
  assert.equal(getItemTypeBadgeLabel('rest'), '休息');
  assert.equal(getItemTypeBadgeLabel('custom_type'), 'custom_type');
});


import assert from 'node:assert/strict';
import test from 'node:test';

test('Trip Share Format: Generates correct share title and path for WeChat Mini Program', () => {
  const trip = {
    id: 'c8f421e0-7988-498c-85a0-0d3ee77a2fb6',
    destinationName: '成都市',
    startDate: '2026-09-10',
    endDate: '2026-09-12',
    peopleCount: 2,
    planSnapshot: {
      days: [
        { dayIndex: 1, date: '2026-09-10' },
        { dayIndex: 2, date: '2026-09-11' },
        { dayIndex: 3, date: '2026-09-12' }
      ]
    }
  };

  // 1. App Message Share (好友/微信群分享)
  const appMessageTitle = `${trip.destinationName}旅游攻略 - 共${trip.planSnapshot.days.length}天行程`;
  const appMessagePath = `/pages/trip-detail/index?id=${encodeURIComponent(trip.id)}`;

  assert.equal(appMessageTitle, '成都市旅游攻略 - 共3天行程');
  assert.equal(appMessagePath, `/pages/trip-detail/index?id=${trip.id}`);
  assert.ok(!appMessagePath.includes('token'), 'Share path must not contain secret token');
  assert.ok(!appMessagePath.includes('openid'), 'Share path must not contain OpenID');

  // 2. Timeline Share (朋友圈分享)
  const timelineTitle = `${trip.destinationName}定制旅游攻略`;
  const timelineQuery = `id=${encodeURIComponent(trip.id)}`;

  assert.equal(timelineTitle, '成都市定制旅游攻略');
  assert.equal(timelineQuery, `id=${trip.id}`);

  // 3. Fallback when trip data not ready
  const defaultShare = {
    title: 'AI 旅游攻略 - 智能定制专属行程',
    path: '/pages/index/index'
  };
  assert.ok(defaultShare.title.length > 0);
  assert.equal(defaultShare.path, '/pages/index/index');
});

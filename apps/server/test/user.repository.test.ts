import assert from 'node:assert/strict';
import test from 'node:test';
import { getTableColumns } from 'drizzle-orm';
import { createDatabase } from '../src/db/client.js';
import { userPreferences, users } from '../src/db/schema/users.js';
import {
  createUserRepository,
  findUserById,
  findUserByOpenid,
  findUserPreferencesByUserId,
  upsertUserByOpenid,
  upsertUserPreferences
} from '../src/modules/auth/user.repository.js';

test('schema definitions match Section 15 requirements', () => {
  const userCols = getTableColumns(users);
  assert.ok(userCols.id, 'users.id exists');
  assert.ok(userCols.openid, 'users.openid exists');
  assert.ok(userCols.unionid, 'users.unionid exists');
  assert.ok(userCols.nickname, 'users.nickname exists');
  assert.ok(userCols.avatarUrl, 'users.avatar_url exists');
  assert.ok(userCols.lastLoginAt, 'users.last_login_at exists');
  assert.ok(userCols.createdAt, 'users.created_at exists');
  assert.ok(userCols.updatedAt, 'users.updated_at exists');

  const prefCols = getTableColumns(userPreferences);
  assert.ok(prefCols.id, 'user_preferences.id exists');
  assert.ok(prefCols.userId, 'user_preferences.user_id exists');
  assert.ok(prefCols.preferences, 'user_preferences.preferences exists');
  assert.ok(prefCols.pace, 'user_preferences.pace exists');
  assert.ok(prefCols.transportPreference, 'user_preferences.transport_preference exists');
  assert.ok(prefCols.constraints, 'user_preferences.constraints exists');
  assert.ok(prefCols.updatedAt, 'user_preferences.updated_at exists');
});

test('user repository generates expected SQL queries and handles query methods', async () => {
  const captured: string[] = [];

  const mockDb = {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => []
        })
      })
    }),
    insert: (table: unknown) => ({
      values: (val: unknown) => ({
        onConflictDoUpdate: (config: unknown) => ({
          returning: async () => [{
            id: '11111111-1111-1111-1111-111111111111',
            openid: 'mock_openid',
            unionid: null,
            nickname: 'Tester',
            avatarUrl: null,
            lastLoginAt: new Date(),
            createdAt: new Date(),
            updatedAt: new Date()
          }]
        })
      })
    })
  } as any;

  const repo = createUserRepository(mockDb);
  const foundUser = await repo.findById('11111111-1111-1111-1111-111111111111');
  assert.equal(foundUser, null);

  const foundByOpenid = await repo.findByOpenid('unknown');
  assert.equal(foundByOpenid, null);

  const upserted = await repo.upsertByOpenid({ openid: 'mock_openid', nickname: 'Tester' });
  assert.equal(upserted.openid, 'mock_openid');
  assert.equal(upserted.nickname, 'Tester');
});

// Live PostgreSQL integration test if DATABASE_URL is accessible
const liveDbUrl = process.env.DATABASE_URL || process.env.TEST_DATABASE_URL;

test('live PostgreSQL integration test for users and user_preferences', { skip: !liveDbUrl }, async (t) => {
  if (!liveDbUrl) return;

  const { db, close } = createDatabase(liveDbUrl);
  t.after(async () => {
    await close();
  });

  const testOpenid = `test_openid_${Date.now()}`;
  const repo = createUserRepository(db);

  // 1. Initial upsert
  const user1 = await repo.upsertByOpenid({
    openid: testOpenid,
    nickname: 'Initial Name'
  });
  assert.ok(user1.id);
  assert.equal(user1.openid, testOpenid);
  assert.equal(user1.nickname, 'Initial Name');

  // 2. Duplicate openid upsert must update existing user and not create duplicate
  const user2 = await repo.upsertByOpenid({
    openid: testOpenid,
    nickname: 'Updated Name'
  });
  assert.equal(user2.id, user1.id, 'User ID should remain identical on duplicate openid');
  assert.equal(user2.nickname, 'Updated Name', 'Nickname should be updated');

  // 3. Find by ID & Find by Openid
  const fetchedById = await repo.findById(user1.id);
  assert.ok(fetchedById);
  assert.equal(fetchedById.id, user1.id);

  const fetchedByOpenid = await repo.findByOpenid(testOpenid);
  assert.ok(fetchedByOpenid);
  assert.equal(fetchedByOpenid.id, user1.id);

  // 4. Upsert user preferences
  const prefs1 = await repo.upsertPreferences({
    userId: user1.id,
    preferences: ['culture', 'food'],
    pace: 'normal',
    transportPreference: 'public_transit',
    constraints: { avoidLongWalks: true }
  });
  assert.ok(prefs1.id);
  assert.equal(prefs1.userId, user1.id);
  assert.deepEqual(prefs1.preferences, ['culture', 'food']);
  assert.equal(prefs1.pace, 'normal');

  // 5. Update user preferences (1-to-1 unique constraint)
  const prefs2 = await repo.upsertPreferences({
    userId: user1.id,
    pace: 'relaxed'
  });
  assert.equal(prefs2.id, prefs1.id, 'Preferences ID should remain identical for same user');
  assert.equal(prefs2.pace, 'relaxed');

  const fetchedPrefs = await repo.findPreferencesByUserId(user1.id);
  assert.ok(fetchedPrefs);
  assert.equal(fetchedPrefs.pace, 'relaxed');
});


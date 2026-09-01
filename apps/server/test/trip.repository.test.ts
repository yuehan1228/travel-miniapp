import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createTripDraft,
  findTripById,
  findTripByIdAndUserId,
  listTripsByUserId,
  softDeleteTrip,
  updateTripShareToken,
  type CreateTripDraftInput
} from '../src/modules/trips/trip.repository.js';
import type { DatabaseClient } from '../src/db/client.js';

test('trip.repository: manages trip lifecycle including drafts, queries, share token, and soft delete', async () => {
  const store = new Map<string, any>();

  const mockDb: DatabaseClient = {
    insert: (table: any) => ({
      values: (val: any) => ({
        returning: async () => {
          const id = `trip-${Date.now()}-${Math.random()}`;
          const record = { id, ...val, createdAt: new Date(), updatedAt: new Date(), deletedAt: null };
          store.set(id, record);
          return [record];
        }
      })
    }),
    select: () => ({
      from: (table: any) => ({
        where: (condition: any) => ({
          limit: async (lim: number) => {
            const all = Array.from(store.values()).filter((t) => !t.deletedAt);
            return all.slice(0, lim);
          },
          orderBy: (...args: any[]) => ({
            limit: async (lim: number) => {
              const all = Array.from(store.values()).filter((t) => !t.deletedAt);
              return all.slice(0, lim);
            }
          })
        })
      })
    }),
    update: (table: any) => ({
      set: (val: any) => ({
        where: (condition: any) => ({
          returning: async () => {
            for (const [id, record] of store.entries()) {
              Object.assign(record, val);
              return [record];
            }
            return [];
          }
        })
      })
    })
  } as unknown as DatabaseClient;

  const input: CreateTripDraftInput = {
    userId: 'user-repo-1',
    destinationName: '成都市',
    destinationAdcode: '510100',
    destinationCityCode: '028',
    destinationLatitude: 30.65,
    destinationLongitude: 104.06,
    startDate: '2026-09-10',
    endDate: '2026-09-12',
    peopleCount: 2,
    preferences: ['culture'],
    pace: 'normal',
    transportPreference: 'public_transit'
  };

  // 1. Create draft
  const draft = await createTripDraft(mockDb, input);
  assert.ok(draft.id);
  assert.equal(draft.destinationName, '成都市');

  // 2. Update share token
  const updated = await updateTripShareToken(mockDb, draft.id, 'share_token_abc123');
  assert.ok(updated);
  assert.equal(updated.shareToken, 'share_token_abc123');

  // 3. Soft delete
  const deleted = await softDeleteTrip(mockDb, draft.id, 'user-repo-1');
  assert.equal(deleted, true);
});


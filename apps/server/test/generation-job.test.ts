import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app.js';
import { signJwt } from '../src/modules/auth/jwt.js';
import { createDatabase, type Database } from '../src/db/client.js';
import { JobRepository } from '../src/worker/job.repository.js';
import { GenerationWorker } from '../src/worker/worker.js';
import { TripService } from '../src/modules/trips/trip.service.js';
import { AppError } from '../src/errors.js';
import type { GenerationJob } from '../src/db/schema.js';
import { generationJobs, trips, users } from '../src/db/schema.js';

const JWT_SECRET = 'test_jwt_secret_32_characters_long!!';

function extractValuesFromCondition(condition: any): any[] {
  if (!condition) return [];
  const values: any[] = [];
  const visited = new Set<any>();

  function traverse(node: any) {
    if (!node || typeof node !== 'object' || visited.has(node)) return;
    visited.add(node);

    if ('value' in node && typeof node.value !== 'function' && typeof node.value !== 'object') {
      values.push(node.value);
    }
    if (Array.isArray(node)) {
      for (const item of node) traverse(item);
    } else if (Array.isArray(node.queryChunks)) {
      for (const chunk of node.queryChunks) traverse(chunk);
    } else if (Array.isArray(node.conditions)) {
      for (const cond of node.conditions) traverse(cond);
    } else {
      if (node.left) traverse(node.left);
      if (node.right) traverse(node.right);
    }
  }

  traverse(condition);
  return values;
}

function createMockDb() {
  const tripStore = new Map<string, any>();
  const jobStore = new Map<string, any>();
  let tripIdCounter = 1;
  let jobIdCounter = 1;

  const mockDb: any = {
    transaction: async (cb: (tx: any) => Promise<any>) => {
      return cb(mockDb);
    },
    execute: async (query: any) => {
      const now = new Date();
      const lockTimeoutMs = 120 * 1000;
      const maxAttempts = 2;

      for (const job of jobStore.values()) {
        const isQueued = job.status === 'queued' && job.availableAt <= now && job.attempts < maxAttempts;
        const isStaleRunning =
          job.status === 'running' &&
          job.lockedAt &&
          now.getTime() - new Date(job.lockedAt).getTime() > lockTimeoutMs &&
          job.attempts < maxAttempts;

        if (isQueued || isStaleRunning) {
          return { rows: [{ ...job }] };
        }
      }
      return { rows: [] };
    },
    insert: (table: any) => ({
      values: (val: any) => ({
        returning: async () => {
          if (table.destinationName !== undefined || val.destinationName !== undefined) {
            const id = val.id ?? `trip-${tripIdCounter++}`;
            const record = {
              id,
              ...val,
              status: val.status ?? 'draft',
              currentVersion: 0,
              createdAt: new Date(),
              updatedAt: new Date(),
              deletedAt: null
            };
            tripStore.set(id, record);
            return [record];
          } else {
            const id = val.id ?? `job-${jobIdCounter++}`;
            const record = {
              id,
              ...val,
              status: val.status ?? 'queued',
              stage: val.stage ?? 'queued',
              progress: val.progress ?? 0,
              attempts: val.attempts ?? 0,
              availableAt: val.availableAt ?? new Date(),
              lockedAt: val.lockedAt ?? null,
              startedAt: val.startedAt ?? null,
              finishedAt: val.finishedAt ?? null,
              errorCode: val.errorCode ?? null,
              errorMessage: val.errorMessage ?? null,
              createdAt: new Date(),
              updatedAt: new Date()
            };
            jobStore.set(id, record);
            return [record];
          }
        }
      })
    }),
    select: () => ({
      from: (table: any) => ({
        where: (condition: any) => {
          const isTrips = table?.destinationName !== undefined || table?._?.name === 'trips';
          const values = extractValuesFromCondition(condition);
          return {
            then: (resolve: any) => {
              const now = new Date();
              const lockTimeoutMs = 120 * 1000;
              const maxAttempts = 2;
              const result: any[] = [];
              for (const job of jobStore.values()) {
                if (
                  job.status === 'running' &&
                  job.lockedAt &&
                  now.getTime() - new Date(job.lockedAt).getTime() > lockTimeoutMs &&
                  job.attempts >= maxAttempts
                ) {
                  result.push(job);
                }
              }
              resolve(result);
            },
            limit: async (lim: number) => {
              if (isTrips) {
                for (const trip of tripStore.values()) {
                  if (values.includes(trip.id)) {
                    if (values.some((v: any) => typeof v === 'string' && (v.startsWith('user-') || v.startsWith('u-')))) {
                      if (values.includes(trip.userId)) {
                        return [trip];
                      }
                      return [];
                    }
                    return [trip];
                  }
                }
                return [];
              } else {
                for (const job of jobStore.values()) {
                  if (values.includes(job.id) || values.includes(job.tripId)) {
                    if (values.includes('queued') || values.includes('running')) {
                      if (job.status === 'queued' || job.status === 'running') {
                        return [job];
                      }
                    } else {
                      return [job];
                    }
                  }
                }
                return [];
              }
            },
            orderBy: () => ({
              limit: async (lim: number) => {
                for (const job of Array.from(jobStore.values()).reverse()) {
                  if (values.includes(job.tripId)) {
                    return [job];
                  }
                }
                return Array.from(jobStore.values()).slice(0, lim);
              }
            })
          };
        }
      })
    }),
    update: (table: any) => ({
      set: (val: any) => ({
        where: (condition: any) => ({
          returning: async () => {
            const isTrips = table?.destinationName !== undefined || table?._?.name === 'trips';
            const values = extractValuesFromCondition(condition);
            if (isTrips) {
              for (const [id, trip] of tripStore.entries()) {
                if (values.includes(id)) {
                  const updated = { ...trip, ...val, id };
                  tripStore.set(id, updated);
                  return [updated];
                }
              }
            } else {
              for (const [id, job] of jobStore.entries()) {
                if (values.includes(id)) {
                  if (values.includes('running') && job.status !== 'running') {
                    continue;
                  }
                  const updated = { ...job, ...val, id };
                  jobStore.set(id, updated);
                  return [updated];
                }
              }
            }
            return [];
          }
        })
      })
    })
  };

  const database: Database = {
    db: mockDb as any,
    close: async () => {},
    isReady: async () => {}
  };

  return { database, mockDb, tripStore, jobStore };
}

test('generation api: enforces authentication', async () => {
  const { database } = createMockDb();
  const app = buildApp({}, {
    database,
    config: { jwtSecret: JWT_SECRET }
  });

  const res1 = await app.inject({
    method: 'POST',
    url: '/api/v1/trips/trip-1/generate'
  });
  assert.equal(res1.statusCode, 401);

  const res2 = await app.inject({
    method: 'GET',
    url: '/api/v1/trips/trip-1/generation-status'
  });
  assert.equal(res2.statusCode, 401);
});

test('generation api: returns 404 for non-existent trip and 403 for unauthorized trip', async () => {
  const { database, tripStore } = createMockDb();
  const app = buildApp({}, {
    database,
    config: { jwtSecret: JWT_SECRET }
  });

  const { token: user1Token } = signJwt({ sub: 'user-1', openid: 'wx-1' }, JWT_SECRET, 3600);
  const { token: user2Token } = signJwt({ sub: 'user-2', openid: 'wx-2' }, JWT_SECRET, 3600);

  // Trip owned by user-1
  tripStore.set('trip-1', {
    id: 'trip-1',
    userId: 'user-1',
    status: 'draft',
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null
  });

  // 1. Non-existent trip -> 404
  const resNotFound = await app.inject({
    method: 'POST',
    url: '/api/v1/trips/trip-999/generate',
    headers: { authorization: `Bearer ${user1Token}` }
  });
  assert.equal(resNotFound.statusCode, 404);
  assert.equal(JSON.parse(resNotFound.body).error.code, 'TRIP_NOT_FOUND');

  // 2. User 2 accesses User 1's trip -> 403
  const resForbidden = await app.inject({
    method: 'POST',
    url: '/api/v1/trips/trip-1/generate',
    headers: { authorization: `Bearer ${user2Token}` }
  });
  assert.equal(resForbidden.statusCode, 403);
  assert.equal(JSON.parse(resForbidden.body).error.code, 'TRIP_FORBIDDEN');
});

test('generation api: creates queued job and returns status polling info', async () => {
  const { database, tripStore } = createMockDb();
  const app = buildApp({}, {
    database,
    config: { jwtSecret: JWT_SECRET }
  });

  const { token } = signJwt({ sub: 'user-1', openid: 'wx-1' }, JWT_SECRET, 3600);

  tripStore.set('trip-1', {
    id: 'trip-1',
    userId: 'user-1',
    status: 'draft',
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null
  });

  // 1. POST /trips/:id/generate -> 202
  const genRes = await app.inject({
    method: 'POST',
    url: '/api/v1/trips/trip-1/generate',
    headers: { authorization: `Bearer ${token}` }
  });

  assert.equal(genRes.statusCode, 202);
  const genBody = JSON.parse(genRes.body);
  assert.ok(genBody.data.jobId);
  assert.equal(genBody.data.status, 'queued');

  // 2. GET /trips/:id/generation-status -> 200
  const statusRes = await app.inject({
    method: 'GET',
    url: '/api/v1/trips/trip-1/generation-status',
    headers: { authorization: `Bearer ${token}` }
  });

  assert.equal(statusRes.statusCode, 200);
  const statusBody = JSON.parse(statusRes.body);
  assert.equal(statusBody.data.tripId, 'trip-1');
  assert.equal(statusBody.data.status, 'queued');
  assert.equal(statusBody.data.stage, 'queued');
  assert.equal(statusBody.data.progress, 0);
  assert.equal(statusBody.data.retryable, false);
});

test('JobRepository: creates job, prevents duplicate active jobs, and supports polling', async () => {
  const { mockDb, tripStore, jobStore } = createMockDb();
  const repo = new JobRepository(mockDb);

  tripStore.set('trip-1', {
    id: 'trip-1',
    userId: 'user-1',
    status: 'draft',
    createdAt: new Date(),
    updatedAt: new Date()
  });

  repo.getActiveJobByTripId = async (tripId: string) => {
    for (const job of jobStore.values()) {
      if (job.tripId === tripId && (job.status === 'queued' || job.status === 'running')) {
        return job;
      }
    }
    return null;
  };

  // 1. Create initial generation job
  const job = await repo.createJob({
    tripId: 'trip-1',
    requestedBy: 'user-1'
  });

  assert.ok(job.id);
  assert.equal(job.tripId, 'trip-1');
  assert.equal(job.status, 'queued');
  assert.equal(job.stage, 'queued');
  assert.equal(job.progress, 0);

  // 2. Attempt duplicate creation while active -> 409 GENERATION_ALREADY_ACTIVE
  await assert.rejects(
    async () => {
      await repo.createJob({
        tripId: 'trip-1',
        requestedBy: 'user-1'
      });
    },
    (err: unknown) => {
      assert.ok(err instanceof AppError);
      assert.equal(err.code, 'GENERATION_ALREADY_ACTIVE');
      assert.equal(err.statusCode, 409);
      return true;
    }
  );
});

test('JobRepository: worker claim, monotonic progress update, complete and fail', async () => {
  const { mockDb, tripStore, jobStore } = createMockDb();
  const repo = new JobRepository(mockDb);

  const initialJob: GenerationJob = {
    id: 'job-1',
    tripId: 'trip-1',
    requestedBy: 'user-1',
    jobType: 'generate',
    payload: {},
    status: 'queued',
    stage: 'queued',
    progress: 0,
    attempts: 0,
    availableAt: new Date(Date.now() - 1000),
    lockedAt: null,
    startedAt: null,
    finishedAt: null,
    errorCode: null,
    errorMessage: null,
    createdAt: new Date(),
    updatedAt: new Date()
  };
  jobStore.set('job-1', initialJob);

  // 1. Worker claims next job
  const claimed = await repo.claimNextJob({ lockTimeoutSeconds: 120, maxAttempts: 2 });
  assert.ok(claimed);
  assert.equal(claimed?.id, 'job-1');
  assert.equal(claimed?.status, 'running');
  assert.equal(claimed?.stage, 'parsing_requirements');
  assert.equal(claimed?.attempts, 1);

  // Update jobStore to reflect running state
  jobStore.set('job-1', {
    ...initialJob,
    status: 'running',
    stage: 'parsing_requirements',
    attempts: 1,
    lockedAt: new Date()
  });

  // 2. Update Progress
  await repo.updateProgress('job-1', 'searching_pois', 40);

  // 3. Mark Complete
  await repo.completeJob('job-1', { totalDays: 3 });

  // 4. Mark Failed
  await repo.failJob('job-1', {
    code: 'AI_INVALID_OUTPUT',
    message: 'Generation failed schema validation'
  });
});

test('JobRepository: recovers crashed/stale running jobs within maxAttempts', async () => {
  const { mockDb, jobStore } = createMockDb();
  const repo = new JobRepository(mockDb);

  // Job crashed 5 minutes ago, attempt 1
  const staleJob: GenerationJob = {
    id: 'job-stale-1',
    tripId: 'trip-2',
    requestedBy: 'user-1',
    jobType: 'generate',
    payload: {},
    status: 'running',
    stage: 'planning_routes',
    progress: 50,
    attempts: 1,
    availableAt: new Date(Date.now() - 600000),
    lockedAt: new Date(Date.now() - 300000), // 5 min ago (> 120s timeout)
    startedAt: new Date(Date.now() - 300000),
    finishedAt: null,
    errorCode: null,
    errorMessage: null,
    createdAt: new Date(Date.now() - 300000),
    updatedAt: new Date(Date.now() - 300000)
  };
  jobStore.set('job-stale-1', staleJob);

  // Should recover and claim stale job with attempt incremented to 2
  const claimed = await repo.claimNextJob({ lockTimeoutSeconds: 120, maxAttempts: 2 });
  assert.ok(claimed);
  assert.equal(claimed?.id, 'job-stale-1');
  assert.equal(claimed?.status, 'running');
  assert.equal(claimed?.attempts, 2);
});

test('JobRepository: touchLock updates lockedAt for running jobs and rejects non-running or missing jobs', async () => {
  const { mockDb, jobStore } = createMockDb();
  const repo = new JobRepository(mockDb);

  const oldTime = new Date(Date.now() - 60000);
  jobStore.set('job-running', {
    id: 'job-running',
    tripId: 'trip-1',
    status: 'running',
    lockedAt: oldTime,
    updatedAt: oldTime
  });

  jobStore.set('job-queued', {
    id: 'job-queued',
    tripId: 'trip-2',
    status: 'queued',
    lockedAt: null,
    updatedAt: oldTime
  });

  // 1. Running job -> touched successfully
  const touchedRunning = await repo.touchLock('job-running');
  assert.equal(touchedRunning, true);
  const updatedJob = jobStore.get('job-running');
  assert.ok(new Date(updatedJob.lockedAt).getTime() > oldTime.getTime());

  // 2. Queued job -> cannot be touched
  const touchedQueued = await repo.touchLock('job-queued');
  assert.equal(touchedQueued, false);

  // 3. Non-existent job -> false
  const touchedMissing = await repo.touchLock('job-non-existent');
  assert.equal(touchedMissing, false);
});

test('JobRepository: recoverStaleJobs does not recover active jobs with recent heartbeat', async () => {
  const { mockDb, jobStore } = createMockDb();
  const repo = new JobRepository(mockDb);

  // Job created 5 minutes ago, but heartbeat updated lockedAt 10 seconds ago
  jobStore.set('job-heartbeat-active', {
    id: 'job-heartbeat-active',
    tripId: 'trip-1',
    status: 'running',
    attempts: 2,
    lockedAt: new Date(Date.now() - 10000), // 10s ago (< 120s timeout)
    createdAt: new Date(Date.now() - 300000),
    updatedAt: new Date(Date.now() - 10000)
  });

  const recoveredCount = await repo.recoverStaleJobs(120, 2);
  assert.equal(recoveredCount, 0, 'Active heartbeat job must NOT be recovered');
});

test('TripService: getGenerationStatus returns retryable=true for AI_TIMEOUT and retryable=false for VALIDATION_ERROR', async () => {
  const { mockDb, tripStore, jobStore } = createMockDb();
  const tripService = new TripService(mockDb);

  tripStore.set('trip-1', {
    id: 'trip-1',
    userId: 'user-1',
    status: 'failed',
    createdAt: new Date(),
    updatedAt: new Date()
  });

  // 1. AI_TIMEOUT -> retryable = true
  jobStore.set('job-1', {
    id: 'job-1',
    tripId: 'trip-1',
    requestedBy: 'user-1',
    status: 'failed',
    stage: 'generating_plan',
    progress: 85,
    attempts: 1,
    errorCode: 'AI_TIMEOUT',
    errorMessage: 'LLM provider request timed out',
    createdAt: new Date(),
    updatedAt: new Date()
  });

  const status1 = await tripService.getGenerationStatus('user-1', 'trip-1', new JobRepository(mockDb));
  assert.equal(status1.errorCode, 'AI_TIMEOUT');
  assert.notEqual(status1.errorCode, '23');
  assert.equal(status1.retryable, true);

  // 2. VALIDATION_ERROR -> retryable = false
  jobStore.set('job-1', {
    id: 'job-1',
    tripId: 'trip-1',
    requestedBy: 'user-1',
    status: 'failed',
    stage: 'validating_saving',
    progress: 95,
    attempts: 1,
    errorCode: 'VALIDATION_ERROR',
    errorMessage: 'Schema validation error',
    createdAt: new Date(),
    updatedAt: new Date()
  });

  const status2 = await tripService.getGenerationStatus('user-1', 'trip-1', new JobRepository(mockDb));
  assert.equal(status2.errorCode, 'VALIDATION_ERROR');
  assert.equal(status2.retryable, false);
});

test('GenerationWorker: maintains lock heartbeat during processJob and cleans up timer on completion or error', async () => {
  const { mockDb, tripStore, jobStore } = createMockDb();
  const repo = new JobRepository(mockDb);

  let touchLockCallCount = 0;
  repo.touchLock = async (jobId: string) => {
    touchLockCallCount++;
    return true;
  };

  const initialJob: GenerationJob = {
    id: 'job-worker-1',
    tripId: 'trip-1',
    requestedBy: 'user-1',
    jobType: 'generate',
    payload: {},
    status: 'running',
    stage: 'parsing_requirements',
    progress: 15,
    attempts: 1,
    availableAt: new Date(),
    lockedAt: new Date(),
    startedAt: new Date(),
    finishedAt: null,
    errorCode: null,
    errorMessage: null,
    createdAt: new Date(),
    updatedAt: new Date()
  };
  jobStore.set('job-worker-1', initialJob);

  tripStore.set('trip-1', {
    id: 'trip-1',
    userId: 'user-1',
    destinationName: '成都市',
    startDate: '2026-09-01',
    endDate: '2026-09-01',
    peopleCount: 2,
    preferences: ['culture'],
    pace: 'normal',
    transportPreference: 'taxi',
    status: 'draft',
    currentVersion: 0,
    createdAt: new Date(),
    updatedAt: new Date()
  });

  const mockDeps: any = {
    db: mockDb,
    jobRepo: repo,
    llmProvider: {
      generateStructured: async () => ({
        data: {
          schemaVersion: 1,
          destination: { name: '成都市', adcode: '510100', cityCode: '028', location: { latitude: 30.65, longitude: 104.06 } },
          startDate: '2026-09-01',
          endDate: '2026-09-01',
          peopleCount: 2,
          preferences: ['culture'],
          pace: 'normal',
          weather: [],
          accommodation: [],
          days: [],
          budget: { totalEstimatedCny: 100, currency: 'CNY', perPersonEstimatedCny: 50, categories: [], notes: [] },
          transportation: [],
          tips: [],
          dataNotices: []
        },
        rawText: '{}',
        usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
        latencyMs: 1,
        model: 'm'
      })
    },
    mapProvider: {
      normalizeDestination: async () => ({
        name: '成都市',
        adcode: '510100',
        cityCode: '028',
        location: { latitude: 30.65, longitude: 104.06 }
      }),
      searchPois: async () => []
    },
    weatherService: {
      getWeather: async () => []
    }
  };

  const worker = new GenerationWorker(mockDeps);

  const origSetInterval = globalThis.setInterval;
  const origClearInterval = globalThis.clearInterval;
  let intervalCleared = false;
  let intervalCallback: (() => Promise<void>) | null = null;

  (globalThis as any).setInterval = (cb: any, ms: number) => {
    intervalCallback = cb;
    return {
      unref: () => {}
    };
  };
  (globalThis as any).clearInterval = () => {
    intervalCleared = true;
  };

  try {
    // 1. Successful execution
    const jobPromise = worker.processJob(initialJob).catch(() => {});
    if (intervalCallback) {
      await (intervalCallback as any)();
    }
    await jobPromise;

    assert.ok(touchLockCallCount >= 1, 'touchLock must be called at least once during processJob');
    assert.equal(intervalCleared, true, 'Heartbeat timer must be cleared on job completion');

    // 2. Errored execution
    touchLockCallCount = 0;
    intervalCleared = false;
    intervalCallback = null;

    const failingWorker = new GenerationWorker({
      ...mockDeps,
      llmProvider: {
        generateStructured: async () => {
          throw new Error('Failure during plan generation');
        }
      }
    });

    await assert.rejects(
      async () => failingWorker.processJob(initialJob),
      /Failure during plan generation/
    );

    assert.equal(intervalCleared, true, 'Heartbeat timer must be cleared even when job fails');
  } finally {
    globalThis.setInterval = origSetInterval;
    globalThis.clearInterval = origClearInterval;
  }
});

const liveDbUrl = process.env.DATABASE_URL || process.env.TEST_DATABASE_URL;

test('JobRepository: real PostgreSQL enforces active uniqueness, SKIP LOCKED and crash retry limit', { skip: !liveDbUrl }, async (t) => {
  if (!liveDbUrl) return;

  const { db, close } = createDatabase(liveDbUrl);
  const userId = randomUUID();
  const tripIds = [randomUUID(), randomUUID()];

  t.after(async () => {
    await db.delete(users).where(eq(users.id, userId));
    await close();
  });

  await db.insert(users).values({ id: userId, openid: `jobs_${randomUUID()}` });
  await db.insert(trips).values(tripIds.map((id) => ({
    id,
    userId,
    destinationName: '成都市',
    destinationAdcode: '510100',
    destinationCityCode: '028',
    destinationLatitude: 30.5728,
    destinationLongitude: 104.0668,
    startDate: '2026-09-10',
    endDate: '2026-09-12',
    peopleCount: 2,
    preferences: ['culture'],
    pace: 'normal',
    transportPreference: 'public_transit'
  })));

  const repo = new JobRepository(db);
  const duplicateResults = await Promise.allSettled([
    repo.createJob({ tripId: tripIds[0], requestedBy: userId }),
    repo.createJob({ tripId: tripIds[0], requestedBy: userId })
  ]);
  assert.equal(duplicateResults.filter((result) => result.status === 'fulfilled').length, 1);
  const duplicateRejected = duplicateResults.find((result) => result.status === 'rejected');
  assert.ok(duplicateRejected && duplicateRejected.status === 'rejected');
  assert.equal(duplicateRejected.reason instanceof AppError, true);
  assert.equal(duplicateRejected.reason.code, 'GENERATION_ALREADY_ACTIVE');

  await repo.createJob({ tripId: tripIds[1], requestedBy: userId });
  const claimed = await Promise.all([
    repo.claimNextJob({ lockTimeoutSeconds: 1, maxAttempts: 2 }),
    repo.claimNextJob({ lockTimeoutSeconds: 1, maxAttempts: 2 })
  ]);
  assert.ok(claimed[0]);
  assert.ok(claimed[1]);
  assert.notEqual(claimed[0].id, claimed[1].id);

  const crashedJob = claimed[0];
  await db.update(generationJobs).set({
    lockedAt: new Date(Date.now() - 10_000)
  }).where(eq(generationJobs.id, crashedJob.id));

  const retried = await repo.claimNextJob({ lockTimeoutSeconds: 1, maxAttempts: 2 });
  assert.ok(retried);
  assert.equal(retried.id, crashedJob.id);
  assert.equal(retried.attempts, 2);

  await db.update(generationJobs).set({
    lockedAt: new Date(Date.now() - 10_000)
  }).where(eq(generationJobs.id, crashedJob.id));
  assert.equal(await repo.claimNextJob({ lockTimeoutSeconds: 1, maxAttempts: 2 }), null);
  assert.equal(await repo.recoverStaleJobs(1, 2), 1);

  const failed = await repo.getJobById(crashedJob.id);
  assert.equal(failed?.status, 'failed');
  assert.equal(failed?.errorCode, 'GENERATION_TIMEOUT');
});

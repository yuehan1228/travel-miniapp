import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { eq } from 'drizzle-orm';
import { buildApp } from '../../src/app.js';
import { createDatabase } from '../../src/db/client.js';
import { aiGenerationLogs, users } from '../../src/db/schema.js';
import { WeatherRepository } from '../../src/modules/weather/weather.repository.js';
import { WeatherService } from '../../src/modules/weather/weather.service.js';
import { StubLLMProvider } from '../../src/providers/llm/llm-provider.js';
import { StubMapProvider } from '../../src/providers/map/map-provider.js';
import { StubRouteProvider } from '../../src/providers/route/route-provider.js';
import { StubWeatherProvider } from '../../src/providers/weather/weather-provider.js';
import type { WechatProvider } from '../../src/providers/wechat/wechat.provider.js';
import { JobRepository } from '../../src/worker/job.repository.js';
import { GenerationWorker } from '../../src/worker/worker.js';
import {
  FIXTURE_DESTINATION_CHENGDU,
  FIXTURE_POIS_CHENGDU,
  FIXTURE_VALID_TRIP_PLAN,
  FIXTURE_WEATHER_CHENGDU_3DAYS
} from '../fixtures/trip-fixtures.js';

const DATABASE_URL = process.env.DATABASE_URL;
const JWT_SECRET = 'postgres_e2e_test_jwt_secret_32_bytes_long';

test(
  'PostgreSQL E2E: login -> draft -> queue -> worker -> detail -> favorite -> share -> delete',
  { skip: !DATABASE_URL },
  async () => {
    const database = createDatabase(DATABASE_URL!);
    const openid = `postgres-e2e-${randomUUID()}`;
    const wechatProvider: WechatProvider = {
      async code2Session() {
        return { openid };
      }
    };
    const mapProvider = new StubMapProvider(
      FIXTURE_DESTINATION_CHENGDU,
      FIXTURE_POIS_CHENGDU
    );
    const weatherService = new WeatherService(
      new StubWeatherProvider(FIXTURE_WEATHER_CHENGDU_3DAYS, {
        minDate: '2026-09-10',
        maxDate: '2026-09-12'
      }),
      new WeatherRepository(database.db)
    );
    const llmProvider = new StubLLMProvider(() => FIXTURE_VALID_TRIP_PLAN);
    const routeProvider = new StubRouteProvider();
    const jobRepo = new JobRepository(database.db);
    let tripId: string | undefined;
    const app = buildApp({}, {
      database,
      wechatProvider,
      weatherService,
      mapProvider,
      llmProvider,
      routeProvider,
      config: {
        nodeEnv: 'test',
        jwtSecret: JWT_SECRET,
        jwtExpiresInSeconds: 3600,
        rateLimitGlobalMax: 1_000,
        rateLimitLoginMax: 1_000,
        rateLimitGenerateMax: 1_000
      }
    });

    try {
      const loginResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/wechat/login',
        payload: { code: 'postgres-e2e-code' }
      });
      assert.equal(loginResponse.statusCode, 200, loginResponse.body);
      const login = loginResponse.json().data;
      const authorization = `Bearer ${login.token}`;

      const createResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/trips',
        headers: { authorization },
        payload: {
          destination: '成都',
          startDate: '2026-09-10',
          endDate: '2026-09-12',
          peopleCount: 2,
          budget: 5_000,
          preferences: ['culture', 'food', 'history'],
          pace: 'normal',
          transportPreference: 'public_transit'
        }
      });
      assert.equal(createResponse.statusCode, 201, createResponse.body);
      tripId = createResponse.json().data.id as string;

      const generateResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/trips/${tripId}/generate`,
        headers: { authorization }
      });
      assert.equal(generateResponse.statusCode, 202, generateResponse.body);

      const worker = new GenerationWorker({
        db: database.db,
        jobRepo,
        llmProvider,
        mapProvider,
        weatherService,
        routeProvider
      });
      assert.equal(await worker.runOnce(), true);

      const statusResponse = await app.inject({
        method: 'GET',
        url: `/api/v1/trips/${tripId}/generation-status`,
        headers: { authorization }
      });
      assert.equal(statusResponse.statusCode, 200, statusResponse.body);
      assert.equal(statusResponse.json().data.status, 'succeeded');
      assert.equal(statusResponse.json().data.progress, 100);

      const detailResponse = await app.inject({
        method: 'GET',
        url: `/api/v1/trips/${tripId}`,
        headers: { authorization }
      });
      assert.equal(detailResponse.statusCode, 200, detailResponse.body);
      assert.equal(detailResponse.json().data.currentVersion, 1);
      assert.equal(detailResponse.json().data.planSnapshot.days.length, 3);

      const favoriteResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/trips/${tripId}/favorite`,
        headers: { authorization },
        payload: { favorite: true }
      });
      assert.equal(favoriteResponse.statusCode, 200, favoriteResponse.body);
      assert.equal(favoriteResponse.json().data.favorite, true);

      const shareResponse = await app.inject({
        method: 'POST',
        url: `/api/v1/trips/${tripId}/share`,
        headers: { authorization }
      });
      assert.equal(shareResponse.statusCode, 200, shareResponse.body);
      const shareToken = shareResponse.json().data.shareToken as string;

      const sharedDetailResponse = await app.inject({
        method: 'GET',
        url: `/api/v1/trips/${tripId}?shareToken=${shareToken}`
      });
      assert.equal(sharedDetailResponse.statusCode, 200, sharedDetailResponse.body);
      assert.equal(sharedDetailResponse.json().data.isOwner, false);
      assert.equal(sharedDetailResponse.json().data.additionalRequirements, null);

      const deleteResponse = await app.inject({
        method: 'DELETE',
        url: `/api/v1/trips/${tripId}`,
        headers: { authorization }
      });
      assert.equal(deleteResponse.statusCode, 204, deleteResponse.body);

      const deletedDetailResponse = await app.inject({
        method: 'GET',
        url: `/api/v1/trips/${tripId}`,
        headers: { authorization }
      });
      assert.equal(deletedDetailResponse.statusCode, 404, deletedDetailResponse.body);
    } finally {
      await app.close();
      if (tripId) {
        await database.db.delete(aiGenerationLogs).where(eq(aiGenerationLogs.tripId, tripId));
      }
      await database.db.delete(users).where(eq(users.openid, openid));
      await database.close();
    }
  }
);

(globalThis as any).ENABLE_INNER_HTML = false;
(globalThis as any).ENABLE_ADJACENT_HTML = false;
(globalThis as any).ENABLE_SIZE_APIS = false;
(globalThis as any).ENABLE_TEMPLATE_CONTENT = false;
(globalThis as any).ENABLE_CLONE_NODE = false;
(globalThis as any).ENABLE_CONTAINS = false;
(globalThis as any).ENABLE_MUTATION_OBSERVER = false;

import assert from 'node:assert/strict';
import test from 'node:test';
import Taro from '@tarojs/taro';
import {
  GENERATION_STAGES,
  getGenerationStatus,
  getStageDisplayInfo,
  getStageIndex,
  startTripGeneration
} from '../src/services/generation.ts';

test('generation service: getStageDisplayInfo and getStageIndex mapping', () => {
  assert.equal(GENERATION_STAGES.length, 6);

  // 1. Check all 6 main stages
  assert.equal(getStageIndex('parsing_requirements'), 0);
  assert.equal(getStageIndex('fetching_weather'), 1);
  assert.equal(getStageIndex('searching_pois'), 2);
  assert.equal(getStageIndex('planning_routes'), 3);
  assert.equal(getStageIndex('generating_plan'), 4);
  assert.equal(getStageIndex('validating_saving'), 5);

  const stage1 = getStageDisplayInfo('parsing_requirements');
  assert.equal(stage1.label, '解析需求');
  assert.equal(stage1.icon, '📝');

  const stage5 = getStageDisplayInfo('generating_plan');
  assert.equal(stage5.label, 'AI 生成');
  assert.equal(stage5.icon, '✨');

  // 2. Check special status stages
  assert.equal(getStageIndex('queued'), 0);
  assert.equal(getStageIndex('succeeded'), 6);
  assert.equal(getStageIndex('failed'), -1);

  const queuedInfo = getStageDisplayInfo('queued');
  assert.equal(queuedInfo.label, '排队等待');

  const succeededInfo = getStageDisplayInfo('succeeded');
  assert.equal(succeededInfo.label, '生成成功');

  const failedInfo = getStageDisplayInfo('failed');
  assert.equal(failedInfo.label, '生成未完成');
});

test('generation service: startTripGeneration and getGenerationStatus API calls', async () => {
  const requestsMade: any[] = [];

  Taro.getStorageSync = (() => ({
    token: 'mock_jwt_token',
    expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    user: { id: 'u-1', nickname: null, avatarUrl: null }
  })) as any;

  Taro.request = (async (opts: any) => {
    requestsMade.push(opts);

    if (opts.url.includes('/trips/trip-100/generate') && opts.method === 'POST') {
      return {
        statusCode: 202,
        data: {
          data: {
            jobId: 'job-999',
            status: 'queued'
          },
          requestId: 'req-gen'
        }
      };
    }

    if (opts.url.includes('/trips/trip-100/generation-status') && opts.method === 'GET') {
      return {
        statusCode: 200,
        data: {
          data: {
            jobId: 'job-999',
            tripId: 'trip-100',
            status: 'running',
            stage: 'planning_routes',
            progress: 70,
            retryable: false,
            errorCode: null,
            errorMessage: null,
            createdAt: '2026-08-31T12:00:00Z',
            updatedAt: '2026-08-31T12:00:05Z'
          },
          requestId: 'req-status'
        }
      };
    }

    throw new Error(`Unhandled request: ${opts.method} ${opts.url}`);
  }) as any;

  // 1. Start generation
  const genResponse = await startTripGeneration('trip-100');
  assert.equal(genResponse.jobId, 'job-999');
  assert.equal(genResponse.status, 'queued');

  // 2. Query status
  const statusResponse = await getGenerationStatus('trip-100');
  assert.equal(statusResponse.jobId, 'job-999');
  assert.equal(statusResponse.tripId, 'trip-100');
  assert.equal(statusResponse.status, 'running');
  assert.equal(statusResponse.stage, 'planning_routes');
  assert.equal(statusResponse.progress, 70);
  assert.equal(statusResponse.retryable, false);

  // 3. Verify request headers and URLs
  assert.equal(requestsMade.length, 2);
  assert.ok(requestsMade[0].header['Authorization'].startsWith('Bearer mock_jwt_token'));
  assert.equal(requestsMade[0].header['content-type'], undefined);
  assert.ok(requestsMade[1].header['Authorization'].startsWith('Bearer mock_jwt_token'));
});

test('generation service: handles failed status response and error unwrap', async () => {
  Taro.getStorageSync = (() => ({
    token: 'mock_jwt_token',
    expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
    user: { id: 'u-1', nickname: null, avatarUrl: null }
  })) as any;

  Taro.request = (async (opts: any) => {
    return {
      statusCode: 200,
      data: {
        data: {
          jobId: 'job-err',
          tripId: 'trip-200',
          status: 'failed',
          stage: 'failed',
          progress: 50,
          retryable: true,
          errorCode: 'AI_INVALID_OUTPUT',
          errorMessage: '生成内容未能通过校验，请重试',
          createdAt: '2026-08-31T12:00:00Z',
          updatedAt: '2026-08-31T12:00:05Z'
        },
        requestId: 'req-err'
      }
    };
  }) as any;

  const status = await getGenerationStatus('trip-200');
  assert.equal(status.status, 'failed');
  assert.equal(status.stage, 'failed');
  assert.equal(status.retryable, true);
  assert.equal(status.errorCode, 'AI_INVALID_OUTPUT');
  assert.ok(status.errorMessage?.includes('未能通过校验'));
});

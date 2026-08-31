import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../src/services/api.ts';
import {
  ERROR_MESSAGES,
  formatUserErrorMessage,
  isNetworkError
} from '../src/services/error-message.ts';

test('formatUserErrorMessage: maps known business error codes to actionable messages', () => {
  assert.equal(
    formatUserErrorMessage(new ApiError('DATE_IN_PAST', 400, 'Bad Request')),
    ERROR_MESSAGES.DATE_IN_PAST
  );
  assert.equal(
    formatUserErrorMessage(new ApiError('TRIP_NOT_FOUND', 404, 'Not Found')),
    ERROR_MESSAGES.TRIP_NOT_FOUND
  );
  assert.equal(
    formatUserErrorMessage(new ApiError('RATE_LIMIT_EXCEEDED', 429, 'Too Many Requests')),
    ERROR_MESSAGES.RATE_LIMIT_EXCEEDED
  );
  assert.equal(
    formatUserErrorMessage(new ApiError('AI_UNAVAILABLE', 503, 'AI Service Down')),
    ERROR_MESSAGES.AI_UNAVAILABLE
  );
  assert.equal(
    formatUserErrorMessage(new ApiError('WEATHER_UNAVAILABLE', 503, 'Weather Down')),
    ERROR_MESSAGES.WEATHER_UNAVAILABLE
  );
  assert.equal(
    formatUserErrorMessage(new ApiError('GENERATION_ALREADY_ACTIVE', 409, 'Conflict')),
    ERROR_MESSAGES.GENERATION_ALREADY_ACTIVE
  );
});

test('formatUserErrorMessage: maps HTTP status codes when code is generic', () => {
  assert.equal(
    formatUserErrorMessage(new ApiError('GENERIC_ERROR', 401, 'Unauthorized')),
    '登录状态已失效，请重新进入'
  );
  assert.equal(
    formatUserErrorMessage(new ApiError('GENERIC_ERROR', 404, 'Not found')),
    '攻略不存在或已被删除'
  );
  assert.equal(
    formatUserErrorMessage(new ApiError('GENERIC_ERROR', 503, 'Service unavailable')),
    '服务暂时不可用，请稍后重试'
  );
});

test('formatUserErrorMessage: handles network exceptions and standard JS errors', () => {
  const offlineErr = new Error('request:fail connection reset by peer');
  assert.equal(formatUserErrorMessage(offlineErr), ERROR_MESSAGES.NETWORK_ERROR);

  const timeoutErr = new Error('request:fail timeout 5000ms');
  assert.equal(formatUserErrorMessage(timeoutErr), ERROR_MESSAGES.TIMEOUT);

  const customErr = new Error('自定义业务校验提示');
  assert.equal(formatUserErrorMessage(customErr), '自定义业务校验提示');

  const unknownErr = null;
  assert.equal(formatUserErrorMessage(unknownErr, '默认提示'), '默认提示');
});

test('isNetworkError: accurately detects network and connection issues', () => {
  assert.equal(isNetworkError(new ApiError('NETWORK_ERROR', 0, 'network down')), true);
  assert.equal(isNetworkError(new ApiError('TIMEOUT', 0, 'timed out')), true);
  assert.equal(isNetworkError(new ApiError('GATEWAY_ERROR', 502, 'Bad gateway')), true);
  assert.equal(isNetworkError(new ApiError('GATEWAY_TIMEOUT', 504, 'Gateway timeout')), true);
  assert.equal(isNetworkError(new Error('request:fail offline')), true);
  assert.equal(isNetworkError(new Error('Failed to fetch')), true);

  assert.equal(isNetworkError(new ApiError('VALIDATION_ERROR', 400, 'Invalid input')), false);
  assert.equal(isNetworkError(new ApiError('TRIP_NOT_FOUND', 404, 'Not found')), false);
});

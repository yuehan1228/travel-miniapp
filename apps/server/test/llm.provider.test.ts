import assert from 'node:assert/strict';
import test from 'node:test';
import { Type } from '@travel-miniapp/schemas';
import {
  OpenAICompatibleProvider,
  isTimeoutLikeError
} from '../src/providers/llm/openai-compatible.provider.js';
import { loadConfig } from '../src/config.js';
import {
  GENERATION_PROMPT_VERSION,
  TRIP_GENERATION_SYSTEM_PROMPT
} from '../src/modules/ai/prompts/generate-trip.js';
import { ProviderError } from '../src/providers/provider-error.js';

test('OpenAICompatibleProvider: requires apiKey in constructor', () => {
  assert.throws(
    () => new OpenAICompatibleProvider({ apiKey: '' }),
    /Missing LLM apiKey/
  );
});

test('LLM config: rejects invalid LLM runtime options and accepts valid values', () => {
  const baseEnv = {
    PORT: '3000',
    HOST: '127.0.0.1',
    DATABASE_URL: 'postgres://localhost/test',
    JWT_SECRET: 'a_very_long_jwt_secret_key_that_is_at_least_32_characters!'
  };

  // Valid defaults
  const cfgDefault = loadConfig({ ...baseEnv });
  assert.equal(cfgDefault.llmStructuredOutputMode, 'json_schema');
  assert.equal(cfgDefault.llmTimeoutMs, undefined);
  assert.equal(cfgDefault.llmMaxRetries, undefined);
  assert.equal(cfgDefault.llmMaxTokens, undefined);
  assert.equal(cfgDefault.llmThinkingMode, undefined);
  assert.equal(cfgDefault.llmReasoningEffort, undefined);

  // Valid explicit configs
  const cfgValid = loadConfig({
    ...baseEnv,
    LLM_STRUCTURED_OUTPUT_MODE: 'json_object',
    LLM_TIMEOUT_MS: '180000',
    LLM_MAX_RETRIES: '1',
    LLM_MAX_TOKENS: '8192',
    LLM_THINKING_MODE: 'disabled',
    LLM_REASONING_EFFORT: 'high'
  });
  assert.equal(cfgValid.llmStructuredOutputMode, 'json_object');
  assert.equal(cfgValid.llmTimeoutMs, 180000);
  assert.equal(cfgValid.llmMaxRetries, 1);
  assert.equal(cfgValid.llmMaxTokens, 8192);
  assert.equal(cfgValid.llmThinkingMode, 'disabled');
  assert.equal(cfgValid.llmReasoningEffort, 'high');

  // Boundaries & edge valid
  const cfgMin = loadConfig({
    ...baseEnv,
    LLM_TIMEOUT_MS: '10000',
    LLM_MAX_RETRIES: '0',
    LLM_MAX_TOKENS: '512',
    LLM_THINKING_MODE: 'enabled'
  });
  assert.equal(cfgMin.llmTimeoutMs, 10000);
  assert.equal(cfgMin.llmMaxRetries, 0);
  assert.equal(cfgMin.llmMaxTokens, 512);
  assert.equal(cfgMin.llmThinkingMode, 'enabled');

  const cfgMax = loadConfig({
    ...baseEnv,
    LLM_TIMEOUT_MS: '300000',
    LLM_MAX_RETRIES: '2',
    LLM_MAX_TOKENS: '16384'
  });
  assert.equal(cfgMax.llmTimeoutMs, 300000);
  assert.equal(cfgMax.llmMaxRetries, 2);
  assert.equal(cfgMax.llmMaxTokens, 16384);

  // Invalid LLM_STRUCTURED_OUTPUT_MODE
  assert.throws(
    () => loadConfig({ ...baseEnv, LLM_STRUCTURED_OUTPUT_MODE: 'invalid_mode' }),
    /LLM_STRUCTURED_OUTPUT_MODE must be either "json_schema" or "json_object"/
  );

  // Invalid LLM_TIMEOUT_MS
  assert.throws(
    () => loadConfig({ ...baseEnv, LLM_TIMEOUT_MS: '9999' }),
    /LLM_TIMEOUT_MS must be an integer between 10000 and 300000/
  );
  assert.throws(
    () => loadConfig({ ...baseEnv, LLM_TIMEOUT_MS: '300001' }),
    /LLM_TIMEOUT_MS must be an integer between 10000 and 300000/
  );

  // Invalid LLM_MAX_RETRIES
  assert.throws(
    () => loadConfig({ ...baseEnv, LLM_MAX_RETRIES: '-1' }),
    /LLM_MAX_RETRIES must be an integer between 0 and 2/
  );
  assert.throws(
    () => loadConfig({ ...baseEnv, LLM_MAX_RETRIES: '3' }),
    /LLM_MAX_RETRIES must be an integer between 0 and 2/
  );

  // Invalid LLM_MAX_TOKENS
  assert.throws(
    () => loadConfig({ ...baseEnv, LLM_MAX_TOKENS: '511' }),
    /LLM_MAX_TOKENS must be an integer between 512 and 16384/
  );
  assert.throws(
    () => loadConfig({ ...baseEnv, LLM_MAX_TOKENS: '16385' }),
    /LLM_MAX_TOKENS must be an integer between 512 and 16384/
  );

  // Invalid LLM_THINKING_MODE
  assert.throws(
    () => loadConfig({ ...baseEnv, LLM_THINKING_MODE: 'invalid_thinking' }),
    /LLM_THINKING_MODE must be either "enabled" or "disabled"/
  );
  assert.throws(
    () => loadConfig({ ...baseEnv, LLM_REASONING_EFFORT: 'maximum' }),
    /LLM_REASONING_EFFORT must be one of "low", "medium", or "high"/
  );
});

test('OpenAICompatibleProvider: rejects a length-truncated response before parsing JSON', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'length',
              message: { role: 'assistant', content: '{"greeting":"partial"}' }
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )) as any;

    const provider = new OpenAICompatibleProvider({ apiKey: 'test-llm-key', maxRetries: 0 });
    await assert.rejects(
      () =>
        provider.generateStructured({
          systemPrompt: 'System',
          userPrompt: 'User',
          schema: Type.Object({ greeting: Type.String() })
        }),
      (err: unknown) =>
        err instanceof ProviderError &&
        err.code === 'AI_INVALID_OUTPUT' &&
        err.message === 'LLM provider response was truncated by the token limit'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAICompatibleProvider: json_schema mode sends json_schema, strict, schema, max_tokens, and thinking if configured', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let capturedBody: any = null;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(init?.body as string);
      return new Response(
        JSON.stringify({
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: JSON.stringify({ greeting: 'hello', score: 99 })
              }
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as any;

    const provider = new OpenAICompatibleProvider({
      apiKey: 'test-llm-key',
      structuredOutputMode: 'json_schema',
      maxTokens: 4096,
      thinkingMode: 'disabled'
    });

    const Schema = Type.Object({
      greeting: Type.String(),
      score: Type.Number()
    });

    const result = await provider.generateStructured<{ greeting: string; score: number }>({
      operation: 'greeting_test',
      systemPrompt: 'System',
      userPrompt: 'User',
      schema: Schema
    });

    assert.equal(result.data.greeting, 'hello');
    assert.ok(capturedBody);
    assert.equal(capturedBody.response_format.type, 'json_schema');
    assert.equal(capturedBody.response_format.json_schema.strict, true);
    assert.ok(capturedBody.response_format.json_schema.schema);
    assert.equal(capturedBody.max_tokens, 4096);
    assert.deepEqual(capturedBody.thinking, { type: 'disabled' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAICompatibleProvider: sends configured reasoning effort to DeepSeek', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let capturedBody: Record<string, unknown> | undefined;
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(init?.body as string) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: '{"greeting":"hello"}' } }]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as typeof fetch;

    const provider = new OpenAICompatibleProvider({
      apiKey: 'test-llm-key',
      structuredOutputMode: 'json_object',
      reasoningEffort: 'high'
    });
    await provider.generateStructured({
      systemPrompt: 'System',
      userPrompt: 'User',
      schema: Type.Object({ greeting: Type.String() })
    });

    assert.equal(capturedBody?.reasoning_effort, 'high');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAICompatibleProvider: json_object mode sends ONLY response_format: { type: "json_object" } without schema fields and omits thinking when undefined', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let capturedBody: any = null;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(init?.body as string);
      return new Response(
        JSON.stringify({
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: JSON.stringify({ greeting: 'hi from json_object', score: 85 })
              }
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as any;

    const provider = new OpenAICompatibleProvider({
      apiKey: 'test-llm-key',
      structuredOutputMode: 'json_object'
    });

    const Schema = Type.Object({
      greeting: Type.String(),
      score: Type.Number()
    });

    const result = await provider.generateStructured<{ greeting: string; score: number }>({
      operation: 'greeting_test',
      systemPrompt: 'System',
      userPrompt: 'User',
      schema: Schema
    });

    assert.equal(result.data.greeting, 'hi from json_object');
    assert.ok(capturedBody);
    assert.deepEqual(capturedBody.response_format, { type: 'json_object' });
    assert.equal(capturedBody.response_format.json_schema, undefined);
    assert.equal(capturedBody.response_format.strict, undefined);
    assert.equal(capturedBody.response_format.schema, undefined);
    assert.equal(capturedBody.max_tokens, 8192, 'Default max_tokens must be 8192');
    assert.equal(capturedBody.thinking, undefined, 'thinking field must be omitted when undefined');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('isTimeoutLikeError: correctly identifies all timeout patterns and error codes', () => {
  // DOMException / Error name TimeoutError
  assert.equal(isTimeoutLikeError({ name: 'TimeoutError', message: 'The operation was aborted due to timeout' }), true);
  // Numeric code 23
  assert.equal(isTimeoutLikeError({ code: 23, message: 'The operation was aborted due to timeout' }), true);
  // String code "23"
  assert.equal(isTimeoutLikeError({ code: '23', message: 'aborted' }), true);
  // ABORT_ERR
  assert.equal(isTimeoutLikeError({ code: 'ABORT_ERR', message: 'aborted due to timeout' }), true);
  // AbortError with timeout message
  assert.equal(isTimeoutLikeError({ name: 'AbortError', message: 'The operation was aborted due to timeout' }), true);
  assert.equal(isTimeoutLikeError({ name: 'AbortError', message: 'Request timed out' }), true);
  // General error with timeout message
  assert.equal(isTimeoutLikeError(new Error('Connection timed out')), true);
  // Nested cause
  assert.equal(isTimeoutLikeError({ message: 'fetch failed', cause: { code: 23, name: 'TimeoutError' } }), true);

  // Non-timeout errors
  assert.equal(isTimeoutLikeError(new Error('Normal validation failed')), false);
  assert.equal(isTimeoutLikeError({ code: 400, message: 'Bad request' }), false);
  assert.equal(isTimeoutLikeError(null), false);
  assert.equal(isTimeoutLikeError(undefined), false);
});

test('OpenAICompatibleProvider: fetch throwing TimeoutError maps to AI_TIMEOUT 503 retryable=true', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let callCount = 0;
    globalThis.fetch = (async () => {
      callCount++;
      const timeoutErr = new Error('The operation was aborted due to timeout');
      timeoutErr.name = 'TimeoutError';
      (timeoutErr as any).code = 23;
      throw timeoutErr;
    }) as any;

    const provider = new OpenAICompatibleProvider({
      apiKey: 'test-llm-key',
      timeoutMs: 30000,
      maxRetries: 0
    });

    await assert.rejects(
      async () =>
        provider.generateStructured({
          systemPrompt: 'sys',
          userPrompt: 'user',
          schema: Type.Object({ a: Type.String() })
        }),
      (err: any) => {
        assert.ok(err instanceof ProviderError);
        assert.equal(err.code, 'AI_TIMEOUT');
        assert.equal(err.statusCode, 503);
        assert.equal(err.retryable, true);
        assert.equal(err.message, 'LLM provider request timed out');
        return true;
      }
    );

    assert.equal(callCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAICompatibleProvider: response.text() throwing code 23 DOMException maps to AI_TIMEOUT 503 retryable=true', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let callCount = 0;
    globalThis.fetch = (async () => {
      callCount++;
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        text: async () => {
          const streamErr = new Error('The operation was aborted due to timeout');
          streamErr.name = 'TimeoutError';
          (streamErr as any).code = 23;
          throw streamErr;
        }
      } as any;
    }) as any;

    const provider = new OpenAICompatibleProvider({
      apiKey: 'test-llm-key',
      timeoutMs: 30000,
      maxRetries: 0
    });

    await assert.rejects(
      async () =>
        provider.generateStructured({
          systemPrompt: 'sys',
          userPrompt: 'user',
          schema: Type.Object({ a: Type.String() })
        }),
      (err: any) => {
        assert.ok(err instanceof ProviderError);
        assert.equal(err.code, 'AI_TIMEOUT');
        assert.equal(err.statusCode, 503);
        assert.equal(err.retryable, true);
        return true;
      }
    );

    assert.equal(callCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAICompatibleProvider: respects maxRetries (LLM_MAX_RETRIES=1 max 2 calls, LLM_MAX_RETRIES=0 max 1 call)', async () => {
  const originalFetch = globalThis.fetch;
  try {
    // 1. maxRetries = 1 -> initial + 1 retry = 2 calls total
    let callCount1 = 0;
    globalThis.fetch = (async () => {
      callCount1++;
      const timeoutErr = new Error('The operation was aborted due to timeout');
      timeoutErr.name = 'TimeoutError';
      (timeoutErr as any).code = 23;
      throw timeoutErr;
    }) as any;

    const provider1 = new OpenAICompatibleProvider({
      apiKey: 'test-llm-key',
      maxRetries: 1,
      retryOptions: { initialDelayMs: 0, sleep: async () => {} }
    });

    await assert.rejects(
      async () =>
        provider1.generateStructured({
          systemPrompt: 'sys',
          userPrompt: 'user',
          schema: Type.Object({ a: Type.String() })
        }),
      (err: any) => err.code === 'AI_TIMEOUT'
    );
    assert.equal(callCount1, 2, 'Must perform at most 2 calls when maxRetries=1');

    // 2. maxRetries = 0 -> only 1 call
    let callCount2 = 0;
    globalThis.fetch = (async () => {
      callCount2++;
      const timeoutErr = new Error('The operation was aborted due to timeout');
      timeoutErr.name = 'TimeoutError';
      throw timeoutErr;
    }) as any;

    const provider2 = new OpenAICompatibleProvider({
      apiKey: 'test-llm-key',
      maxRetries: 0,
      retryOptions: { initialDelayMs: 0, sleep: async () => {} }
    });

    await assert.rejects(
      async () =>
        provider2.generateStructured({
          systemPrompt: 'sys',
          userPrompt: 'user',
          schema: Type.Object({ a: Type.String() })
        }),
      (err: any) => err.code === 'AI_TIMEOUT'
    );
    assert.equal(callCount2, 1, 'Must perform only 1 call when maxRetries=0');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAICompatibleProvider: json_schema request with 400 response_format unsupported triggers 1-time fallback to json_object and succeeds', async () => {
  const originalFetch = globalThis.fetch;
  try {
    const callBodies: any[] = [];
    let callCount = 0;

    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      callCount++;
      const body = JSON.parse(init?.body as string);
      callBodies.push(body);

      if (callCount === 1) {
        // First call fails with 400 unsupported json_schema
        return new Response(
          JSON.stringify({
            error: {
              code: 'invalid_parameter_error',
              message: 'response_format of type json_schema is not supported for this model',
              param: 'response_format',
              type: 'invalid_request_error'
            }
          }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        );
      }

      // Second call (fallback with json_object) succeeds
      return new Response(
        JSON.stringify({
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                // Model returned wrapped in code fence in json mode
                content: '```json\n{"greeting": "fallback success", "score": 100}\n```'
              }
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as any;

    const provider = new OpenAICompatibleProvider({
      apiKey: 'test-llm-key',
      structuredOutputMode: 'json_schema'
    });

    const Schema = Type.Object({
      greeting: Type.String(),
      score: Type.Number()
    });

    const result = await provider.generateStructured<{ greeting: string; score: number }>({
      operation: 'fallback_test',
      systemPrompt: 'System',
      userPrompt: 'User',
      schema: Schema
    });

    assert.equal(callCount, 2);
    assert.equal(callBodies[0].response_format.type, 'json_schema');
    assert.deepEqual(callBodies[1].response_format, { type: 'json_object' });
    assert.equal(result.data.greeting, 'fallback success');
    assert.equal(result.data.score, 100);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAICompatibleProvider: non-format 400 error does NOT fallback and throws sanitized ProviderError', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let callCount = 0;
    globalThis.fetch = (async () => {
      callCount++;
      return new Response(
        JSON.stringify({
          error: {
            code: 'context_length_exceeded',
            message: 'This model maximum context length is 8192 tokens. However, your messages resulted in 9000 tokens.',
            type: 'invalid_request_error'
          }
        }),
        { status: 400, headers: { 'content-type': 'application/json' } }
      );
    }) as any;

    const provider = new OpenAICompatibleProvider({
      apiKey: 'test-llm-key',
      structuredOutputMode: 'json_schema'
    });

    await assert.rejects(
      async () =>
        provider.generateStructured({
          operation: 'no_fallback_test',
          systemPrompt: 'System',
          userPrompt: 'User',
          schema: Type.Object({ a: Type.String() })
        }),
      (err: any) => {
        assert.ok(err instanceof ProviderError);
        assert.equal(err.statusCode, 400);
        assert.equal(err.code, 'VALIDATION_ERROR');
        assert.ok(err.message.includes('context length'));
        return true;
      }
    );

    assert.equal(callCount, 1, 'Must NOT trigger fallback on non-format error');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAICompatibleProvider: 401, 429, 5xx do NOT trigger fallback', async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const status of [401, 429, 500]) {
      let callCount = 0;
      globalThis.fetch = (async () => {
        callCount++;
        return new Response(
          JSON.stringify({ error: { message: `Error with status ${status}` } }),
          { status, headers: { 'content-type': 'application/json' } }
        );
      }) as any;

      const provider = new OpenAICompatibleProvider({
        apiKey: 'test-llm-key',
        structuredOutputMode: 'json_schema',
        maxRetries: 0,
        retryOptions: { maxRetries: 0 }
      });

      await assert.rejects(
        async () =>
          provider.generateStructured({
            operation: 'status_test',
            systemPrompt: 'System',
            userPrompt: 'User',
            schema: Type.Object({ a: Type.String() })
          }),
        (err: any) => {
          assert.ok(err instanceof ProviderError);
          return true;
        }
      );

      assert.equal(callCount, 1, `Status ${status} must not trigger fallback`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAICompatibleProvider: error detail is sanitized, truncated <= 300 chars, and does not leak secrets or prompt', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => {
      return new Response(
        JSON.stringify({
          error: {
            code: 'invalid_param',
            message: `Bearer sk-secret1234567890 key=mysecretkey happened on ${'x'.repeat(400)}`,
            param: 'custom_param'
          }
        }),
        { status: 400, headers: { 'content-type': 'application/json' } }
      );
    }) as any;

    const provider = new OpenAICompatibleProvider({
      apiKey: 'test-llm-key',
      structuredOutputMode: 'json_object'
    });

    await assert.rejects(
      async () =>
        provider.generateStructured({
          operation: 'secret_leak_test',
          systemPrompt: 'System with secret info',
          userPrompt: 'User with confidential notes',
          schema: Type.Object({ a: Type.String() })
        }),
      (err: any) => {
        assert.ok(err instanceof ProviderError);
        assert.ok(!err.message.includes('sk-secret1234567890'), 'Must not leak Bearer secret');
        assert.ok(!err.message.includes('mysecretkey'), 'Must not leak api key');
        assert.ok(err.message.includes('Bearer ***'));
        assert.ok(err.message.length <= 300, 'Must be truncated to at most 300 characters');
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Prompt contract: generate-trip prompt specifies strict OUTPUT CONTRACT, shape example, and version 2026-09-02.v4', () => {
  assert.equal(GENERATION_PROMPT_VERSION, '2026-09-02.v4');
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('OUTPUT CONTRACT:'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('Return exactly one valid JSON object.'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('Do not wrap the response in Markdown or code fences.'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('The first non-whitespace character must be "{" and the last must be "}'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('All attraction and food poiId values must come from allowedPoiIds.'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('OUTPUT FORMAT SHAPE EXAMPLE'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('<allowedPoiId>'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('"schemaVersion": 1'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('"destination":'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('"days":'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('"budget":'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('"transportation":'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('Geographic Proximity & Route Optimization'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('suggestedDayIndex'));
});


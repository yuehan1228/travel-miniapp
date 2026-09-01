import assert from 'node:assert/strict';
import test from 'node:test';
import { Type } from '@travel-miniapp/schemas';
import { OpenAICompatibleProvider } from '../src/providers/llm/openai-compatible.provider.js';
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

test('LLM config: rejects invalid LLM_STRUCTURED_OUTPUT_MODE and accepts json_schema / json_object', () => {
  const baseEnv = {
    PORT: '3000',
    HOST: '127.0.0.1',
    DATABASE_URL: 'postgres://localhost/test',
    JWT_SECRET: 'a_very_long_jwt_secret_key_that_is_at_least_32_characters!'
  };

  // Valid json_schema (default or explicit)
  const cfgDefault = loadConfig({ ...baseEnv });
  assert.equal(cfgDefault.llmStructuredOutputMode, 'json_schema');

  const cfgSchema = loadConfig({ ...baseEnv, LLM_STRUCTURED_OUTPUT_MODE: 'json_schema' });
  assert.equal(cfgSchema.llmStructuredOutputMode, 'json_schema');

  // Valid json_object
  const cfgObject = loadConfig({ ...baseEnv, LLM_STRUCTURED_OUTPUT_MODE: 'json_object' });
  assert.equal(cfgObject.llmStructuredOutputMode, 'json_object');

  // Invalid value must throw
  assert.throws(
    () => loadConfig({ ...baseEnv, LLM_STRUCTURED_OUTPUT_MODE: 'invalid_mode' }),
    /LLM_STRUCTURED_OUTPUT_MODE must be either "json_schema" or "json_object"/
  );
});

test('OpenAICompatibleProvider: json_schema mode sends json_schema, strict, and schema', async () => {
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
      structuredOutputMode: 'json_schema'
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
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAICompatibleProvider: json_object mode sends ONLY response_format: { type: "json_object" }', async () => {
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

test('Prompt contract: generate-trip prompt specifies strict OUTPUT CONTRACT and version 2026-09-01.v2', () => {
  assert.equal(GENERATION_PROMPT_VERSION, '2026-09-01.v2');
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('OUTPUT CONTRACT:'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('Return exactly one valid JSON object.'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('Do not wrap the response in Markdown or code fences.'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('The first non-whitespace character must be "{" and the last must be "}'));
  assert.ok(TRIP_GENERATION_SYSTEM_PROMPT.includes('All attraction and food poiId values must come from allowedPoiIds.'));
});


import assert from 'node:assert/strict';
import test from 'node:test';
import { Type } from '@travel-miniapp/schemas';
import { OpenAICompatibleProvider } from '../src/providers/llm/openai-compatible.provider.js';

test('OpenAICompatibleProvider: requires apiKey in constructor', () => {
  assert.throws(
    () => new OpenAICompatibleProvider({ apiKey: '' }),
    /Missing LLM apiKey/
  );
});

test('OpenAICompatibleProvider: generateStructured sends proper body and parses structured output', async () => {
  const originalFetch = globalThis.fetch;
  try {
    let capturedReq: any = null;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      capturedReq = { url: String(url), init };
      return new Response(
        JSON.stringify({
          id: 'chatcmpl-test-123',
          model: 'gpt-4o-mini',
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: JSON.stringify({ greeting: 'hello', score: 98 })
              },
              finish_reason: 'stop'
            }
          ],
          usage: {
            prompt_tokens: 150,
            completion_tokens: 40,
            total_tokens: 190
          }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as any;

    const provider = new OpenAICompatibleProvider({
      apiKey: 'test-llm-key-12345',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini'
    });

    const Schema = Type.Object({
      greeting: Type.String(),
      score: Type.Number()
    });

    const result = await provider.generateStructured<{ greeting: string; score: number }>({
      operation: 'test_op',
      systemPrompt: 'You are a test assistant',
      userPrompt: 'Say hello with score',
      schema: Schema
    });

    assert.equal(result.data.greeting, 'hello');
    assert.equal(result.data.score, 98);
    assert.equal(result.usage.totalTokens, 190);
    assert.ok(capturedReq);
    const authHeader = capturedReq.init.headers['Authorization'] || capturedReq.init.headers['authorization'];
    assert.ok(authHeader && authHeader.includes('test-llm-key-12345'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

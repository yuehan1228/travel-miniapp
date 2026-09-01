import { Value, type TSchema } from '@travel-miniapp/schemas';
import { AppError } from '../../errors.js';
import { ProviderError } from '../provider-error.js';
import { parseRetryAfterHeader, withRetry } from '../retry.js';
import type {
  LLMProvider,
  LLMStructuredInput,
  LLMStructuredOutput,
  LLMUsage
} from './llm-provider.js';
import type { LLMProviderConfig } from './llm.config.js';

interface OpenAIResponseChoice {
  index: number;
  message?: {
    role: string;
    content?: string | null;
    refusal?: string | null;
  };
  finish_reason?: string;
}

interface OpenAICompletionResponse {
  id?: string;
  model?: string;
  choices?: OpenAIResponseChoice[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

export class OpenAICompatibleProvider implements LLMProvider {
  constructor(private readonly config: LLMProviderConfig) {
    if (!config.apiKey) {
      throw new Error('Missing LLM apiKey');
    }
  }

  async generateStructured<T = unknown>(input: LLMStructuredInput<T>): Promise<LLMStructuredOutput<T>> {
    const startTime = Date.now();
    const model =
      input.model ||
      (input.operation && this.config.operationModels?.[input.operation]) ||
      this.config.model ||
      'gpt-4o-mini';

    const baseUrl = (this.config.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
    const url = `${baseUrl}/chat/completions`;

    const schemaName =
      input.schemaName ||
      (input.operation ? `${input.operation.replace(/[^a-zA-Z0-9_]/g, '_')}_response` : 'structured_output');

    const requestBody: Record<string, unknown> = {
      model,
      messages: [
        { role: 'system', content: input.systemPrompt },
        { role: 'user', content: input.userPrompt }
      ],
      temperature: input.temperature ?? 0.2
    };

    if (this.config.enableJsonSchema !== false) {
      requestBody.response_format = {
        type: 'json_schema',
        json_schema: {
          name: schemaName,
          strict: true,
          schema: input.schema
        }
      };
    } else {
      requestBody.response_format = { type: 'json_object' };
    }

    const rawData = await withRetry(async () => {
      let response: Response;

      try {
        response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.config.apiKey}`
          },
          body: JSON.stringify(requestBody),
          signal: AbortSignal.timeout(this.config.timeoutMs ?? 30_000)
        });
      } catch (err: unknown) {
        if (err instanceof AppError) {
          throw err;
        }
        if (err instanceof Error && err.name === 'TimeoutError') {
          throw new ProviderError({
            provider: 'openai_compatible',
            code: 'AI_UNAVAILABLE',
            statusCode: 503,
            message: 'LLM provider request timed out',
            retryable: true,
            cause: err
          });
        }
        throw new ProviderError({
          provider: 'openai_compatible',
          code: 'AI_UNAVAILABLE',
          statusCode: 503,
          message: 'LLM provider service unavailable',
          retryable: true,
          cause: err
        });
      }

      if (!response.ok) {
        const retryAfterMs = parseRetryAfterHeader(response.headers?.get('Retry-After'));
        if (response.status === 401 || response.status === 403) {
          throw new ProviderError({
            provider: 'openai_compatible',
            code: 'UNAUTHORIZED',
            statusCode: 502,
            message: 'LLM provider authentication failed',
            retryable: false
          });
        }
        if (response.status === 429) {
          throw new ProviderError({
            provider: 'openai_compatible',
            code: 'PROVIDER_QUOTA_EXCEEDED',
            statusCode: 429,
            message: 'LLM provider quota exceeded or rate limited',
            retryable: true,
            retryAfterMs
          });
        }
        if (response.status === 400) {
          throw new ProviderError({
            provider: 'openai_compatible',
            code: 'VALIDATION_ERROR',
            statusCode: 400,
            message: 'Invalid request parameter for LLM provider',
            retryable: false
          });
        }
        throw new ProviderError({
          provider: 'openai_compatible',
          code: 'AI_UNAVAILABLE',
          statusCode: 503,
          message: `LLM provider HTTP error: ${response.status}`,
          retryable: true
        });
      }

      return (await response.json()) as OpenAICompletionResponse;
    }, this.config.retryOptions);

    if (!rawData.choices || !Array.isArray(rawData.choices) || rawData.choices.length === 0) {
      throw new ProviderError({
        provider: 'openai_compatible',
        code: 'AI_INVALID_OUTPUT',
        statusCode: 502,
        message: 'LLM provider returned no choices',
        retryable: false
      });
    }

    const choice = rawData.choices[0];
    if (choice.message?.refusal) {
      throw new ProviderError({
        provider: 'openai_compatible',
        code: 'AI_INVALID_OUTPUT',
        statusCode: 502,
        message: `LLM model refused request: ${choice.message.refusal}`,
        retryable: false
      });
    }

    const content = choice.message?.content?.trim();
    if (!content) {
      throw new ProviderError({
        provider: 'openai_compatible',
        code: 'AI_INVALID_OUTPUT',
        statusCode: 502,
        message: 'LLM provider returned empty response content',
        retryable: false
      });
    }

    let parsedData: unknown;
    try {
      parsedData = JSON.parse(content);
    } catch {
      throw new ProviderError({
        provider: 'openai_compatible',
        code: 'AI_INVALID_OUTPUT',
        statusCode: 502,
        message: 'Invalid JSON returned by LLM provider',
        retryable: false
      });
    }

    // Validate parsed output against TypeBox schema if available
    try {
      if (typeof input.schema === 'object' && input.schema !== null) {
        const isTypeBoxSchema = 'type' in input.schema || 'anyOf' in input.schema || 'allOf' in input.schema;
        if (isTypeBoxSchema) {
          const isValid = Value.Check(input.schema as TSchema, parsedData);
          if (!isValid) {
            throw new ProviderError({
              provider: 'openai_compatible',
              code: 'AI_INVALID_OUTPUT',
              statusCode: 502,
              message: 'LLM output failed schema validation',
              retryable: false
            });
          }
        }
      }
    } catch (err: unknown) {
      if (err instanceof AppError) {
        throw err;
      }
    }

    const usage: LLMUsage = {
      inputTokens: rawData.usage?.prompt_tokens ?? 0,
      outputTokens: rawData.usage?.completion_tokens ?? 0,
      totalTokens: rawData.usage?.total_tokens ?? 0
    };

    const latencyMs = Math.max(1, Date.now() - startTime);

    return {
      data: parsedData as T,
      rawText: content,
      usage,
      latencyMs,
      model: rawData.model || model
    };
  }
}

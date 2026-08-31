import { Value, type TSchema } from '@travel-miniapp/schemas';
import { AppError } from '../../errors.js';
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

    let rawData: OpenAICompletionResponse;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.config.apiKey}`
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(this.config.timeoutMs ?? 30_000)
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new AppError('UNAUTHORIZED', 502, 'LLM provider authentication failed');
        }
        if (response.status === 429) {
          throw new AppError('PROVIDER_QUOTA_EXCEEDED', 429, 'LLM provider quota exceeded or rate limited');
        }
        if (response.status === 400) {
          throw new AppError('VALIDATION_ERROR', 400, 'Invalid request parameter for LLM provider');
        }
        throw new AppError('AI_UNAVAILABLE', 503, `LLM provider HTTP error: ${response.status}`);
      }

      rawData = (await response.json()) as OpenAICompletionResponse;
    } catch (err: unknown) {
      if (err instanceof AppError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'TimeoutError') {
        throw new AppError('AI_UNAVAILABLE', 503, 'LLM provider request timed out');
      }
      throw new AppError('AI_UNAVAILABLE', 503, 'LLM provider service unavailable');
    }

    if (!rawData.choices || !Array.isArray(rawData.choices) || rawData.choices.length === 0) {
      throw new AppError('AI_INVALID_OUTPUT', 502, 'LLM provider returned no choices');
    }

    const choice = rawData.choices[0];
    if (choice.message?.refusal) {
      throw new AppError('AI_INVALID_OUTPUT', 502, `LLM model refused request: ${choice.message.refusal}`);
    }

    const content = choice.message?.content?.trim();
    if (!content) {
      throw new AppError('AI_INVALID_OUTPUT', 502, 'LLM provider returned empty response content');
    }

    let parsedData: unknown;
    try {
      parsedData = JSON.parse(content);
    } catch {
      throw new AppError('AI_INVALID_OUTPUT', 502, 'Invalid JSON returned by LLM provider');
    }

    // Validate parsed output against TypeBox schema if available
    try {
      if (typeof input.schema === 'object' && input.schema !== null) {
        const isTypeBoxSchema = 'type' in input.schema || 'anyOf' in input.schema || 'allOf' in input.schema;
        if (isTypeBoxSchema) {
          const isValid = Value.Check(input.schema as TSchema, parsedData);
          if (!isValid) {
            throw new AppError('AI_INVALID_OUTPUT', 502, 'LLM output failed schema validation');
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


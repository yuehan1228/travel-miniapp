import { Value, type TSchema } from '@travel-miniapp/schemas';
import OpenAI, { APIError } from 'openai';
import { AppError } from '../../errors.js';
import { ProviderError } from '../provider-error.js';
import { parseRetryAfterHeader, withRetry } from '../retry.js';
import type {
  LLMProvider,
  LLMStructuredInput,
  LLMStructuredOutput,
  LLMUsage
} from './llm-provider.js';
import type { LLMProviderConfig, LLMStructuredOutputMode } from './llm.config.js';

type DeepSeekChatCompletionParams = OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming & {
  thinking?: { type: 'enabled' | 'disabled' };
};

interface SanitizedErrorDetail {
  code?: string;
  message: string;
  param?: string;
  type?: string;
  isFormatError: boolean;
}

function extractSanitizedErrorDetail(rawText: string, status: number): SanitizedErrorDetail {
  let code: string | undefined;
  let message: string | undefined;
  let param: string | undefined;
  let type: string | undefined;

  try {
    const parsed = JSON.parse(rawText);
    const errObj = parsed?.error || parsed;
    if (errObj && typeof errObj === 'object') {
      if (typeof errObj.code === 'string' || typeof errObj.code === 'number') {
        code = String(errObj.code);
      }
      if (typeof errObj.message === 'string') {
        message = errObj.message;
      }
      if (typeof errObj.param === 'string') {
        param = errObj.param;
      }
      if (typeof errObj.type === 'string') {
        type = errObj.type;
      }
    }
  } catch {
    if (rawText && rawText.trim()) {
      message = rawText.trim();
    }
  }

  let cleanMsg = (message || '').replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer ***');
  cleanMsg = cleanMsg.replace(/(api[-_]?key|key|secret|password|token)\s*[:=]\s*([A-Za-z0-9._-]+)/gi, '$1=***');

  const combined = `${code || ''} ${cleanMsg} ${param || ''} ${type || ''}`.toLowerCase();
  const formatKeywords = [
    'response_format',
    'json_schema',
    'structured output',
    'unsupported',
    'unknown parameter',
    'unrecognized parameter',
    'invalid parameter'
  ];

  const nonFormatKeywords = [
    'context length',
    'context_length',
    'maximum context',
    'invalid model',
    'model not found',
    'billing',
    'quota',
    'insufficient_quota'
  ];

  const hasFormatKeyword = formatKeywords.some((k) => combined.includes(k));
  const hasNonFormatKeyword = nonFormatKeywords.some((k) => combined.includes(k));
  const isFormatError = status === 400 && hasFormatKeyword && !hasNonFormatKeyword;

  let finalDetail = '';
  if (param && cleanMsg) {
    finalDetail = `LLM provider rejected parameter "${param}": ${cleanMsg}`;
  } else if (cleanMsg) {
    finalDetail = `LLM provider error [${code || status}]: ${cleanMsg}`;
  } else {
    finalDetail = `Invalid request parameter for LLM provider (${status})`;
  }

  if (finalDetail.length > 300) {
    finalDetail = finalDetail.slice(0, 297) + '...';
  }

  return {
    code,
    message: finalDetail,
    param,
    type,
    isFormatError
  };
}

export function isTimeoutLikeError(error: unknown): boolean {
  if (!error) return false;

  const check = (err: unknown): boolean => {
    if (!err || typeof err !== 'object') return false;

    const details = err as { name?: unknown; code?: unknown; message?: unknown; cause?: unknown };
    const name = typeof details.name === 'string' ? details.name : '';
    const code = details.code;
    const message = typeof details.message === 'string' ? details.message : '';

    if (name === 'TimeoutError' || name === 'APIConnectionTimeoutError') return true;
    if (code === 23 || code === '23' || code === 'ABORT_ERR' || code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT') {
      return true;
    }
    if (name === 'AbortError') {
      if (code === 23 || code === '23' || /timeout|timed\s*out|aborted due to timeout/i.test(message)) {
        return true;
      }
      return true;
    }
    if (/aborted due to timeout|timed\s*out|timeout/i.test(message)) {
      return true;
    }

    if (details.cause && typeof details.cause === 'object') {
      return check(details.cause);
    }

    return false;
  };

  return check(error);
}

function getApiErrorStatus(error: unknown): number | undefined {
  return error instanceof APIError ? error.status : undefined;
}

function getApiErrorDetail(error: APIError): SanitizedErrorDetail {
  return extractSanitizedErrorDetail(JSON.stringify(error.error ?? {}), error.status ?? 500);
}

function isFormatFallbackError(error: unknown): boolean {
  return (
    error instanceof ProviderError &&
    error.code === 'VALIDATION_ERROR' &&
    typeof error.cause === 'object' &&
    error.cause !== null &&
    (error.cause as { isFormatError?: unknown }).isFormatError === true
  );
}

export class OpenAICompatibleProvider implements LLMProvider {
  private readonly client: OpenAI;

  constructor(private readonly config: LLMProviderConfig) {
    if (!config.apiKey) {
      throw new Error('Missing LLM apiKey');
    }
    this.client = new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.baseUrl ?? 'https://api.deepseek.com',
      timeout: config.timeoutMs ?? 180_000,
      maxRetries: 0
    });
  }

  async generateStructured<T = unknown>(input: LLMStructuredInput<T>): Promise<LLMStructuredOutput<T>> {
    const startTime = Date.now();
    const model =
      input.model ||
      (input.operation && this.config.operationModels?.[input.operation]) ||
      this.config.model ||
      'gpt-4o-mini';

    const schemaName =
      input.schemaName ||
      (input.operation ? `${input.operation.replace(/[^a-zA-Z0-9_]/g, '_')}_response` : 'structured_output');

    const configuredMode: LLMStructuredOutputMode =
      this.config.structuredOutputMode ??
      (this.config.enableJsonSchema !== false ? 'json_schema' : 'json_object');

    const executeRequest = async (mode: LLMStructuredOutputMode) => {
      const requestBody: DeepSeekChatCompletionParams = {
        model,
        messages: [
          {
            role: 'system',
            content: `${input.systemPrompt}\n\nReturn exactly one JSON object matching the supplied schema. Do not include Markdown, explanations, reasoning, comments, or any text before or after the JSON.`
          },
          { role: 'user', content: input.userPrompt }
        ],
        temperature: input.temperature ?? 0.2,
        max_tokens: this.config.maxTokens ?? 8192,
        stream: false,
        ...(this.config.reasoningEffort ? { reasoning_effort: this.config.reasoningEffort } : {})
      };

      if (this.config.thinkingMode) {
        requestBody.thinking = { type: this.config.thinkingMode };
      }

      if (mode === 'json_schema') {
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

      return withRetry(
        async () => {
          try {
            return await this.client.chat.completions.create(requestBody);
          } catch (err: unknown) {
            if (err instanceof AppError) {
              throw err;
            }
            if (isTimeoutLikeError(err)) {
              throw new ProviderError({
                provider: 'openai_compatible',
                code: 'AI_TIMEOUT',
                statusCode: 503,
                message: 'LLM provider request timed out',
                retryable: true,
                cause: err
              });
            }
            if (err instanceof APIError) {
              const status = getApiErrorStatus(err) ?? 503;
              const retryAfterMs = parseRetryAfterHeader(err.headers?.get('retry-after'));
              if (status === 401 || status === 403) {
                throw new ProviderError({
                  provider: 'openai_compatible',
                  code: 'UNAUTHORIZED',
                  statusCode: 502,
                  message: 'LLM provider authentication failed',
                  retryable: false
                });
              }
              if (status === 429) {
                throw new ProviderError({
                  provider: 'openai_compatible',
                  code: 'PROVIDER_QUOTA_EXCEEDED',
                  statusCode: 429,
                  message: 'LLM provider quota exceeded or rate limited',
                  retryable: true,
                  retryAfterMs
                });
              }
              if (status >= 500) {
                throw new ProviderError({
                  provider: 'openai_compatible',
                  code: 'AI_UNAVAILABLE',
                  statusCode: 503,
                  message: `LLM provider HTTP error: ${status}`,
                  retryable: true
                });
              }
              const detail = getApiErrorDetail(err);
              throw new ProviderError({
                provider: 'openai_compatible',
                code: 'VALIDATION_ERROR',
                statusCode: 400,
                message: detail.message,
                retryable: false,
                cause: { isFormatError: detail.isFormatError, detail }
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
        },
        {
          ...this.config.retryOptions,
          maxRetries: this.config.maxRetries ?? this.config.retryOptions?.maxRetries ?? 1
        }
      );
    };

    let rawData: OpenAI.Chat.Completions.ChatCompletion;
    try {
      rawData = await executeRequest(configuredMode);
    } catch (err: unknown) {
      if (
        configuredMode === 'json_schema' &&
        isFormatFallbackError(err)
      ) {
        // Controlled 1-time fallback to json_object mode
        rawData = await executeRequest('json_object');
      } else {
        throw err;
      }
    }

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

    if (choice.finish_reason === 'length') {
      throw new ProviderError({
        provider: 'openai_compatible',
        code: 'AI_INVALID_OUTPUT',
        statusCode: 502,
        message: 'LLM provider response was truncated by the token limit',
        retryable: false
      });
    }

    let content = choice.message?.content?.trim();
    if (!content) {
      throw new ProviderError({
        provider: 'openai_compatible',
        code: 'AI_INVALID_OUTPUT',
        statusCode: 502,
        message: 'LLM provider returned empty response content',
        retryable: false
      });
    }

    if (content.startsWith('```')) {
      content = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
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
            const errs = [...Value.Errors(input.schema as TSchema, parsedData)];
            const details = errs
              .slice(0, 3)
              .map((e) => `${e.path || '#'}: ${e.message}`)
              .join('; ');
            throw new ProviderError({
              provider: 'openai_compatible',
              code: 'AI_INVALID_OUTPUT',
              statusCode: 502,
              message: details
                ? `LLM output failed schema validation: ${details}`
                : 'LLM output failed schema validation',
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

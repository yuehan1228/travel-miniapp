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
import type { LLMProviderConfig, LLMStructuredOutputMode } from './llm.config.js';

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

  const check = (err: any): boolean => {
    if (!err || typeof err !== 'object') return false;

    const name = typeof err.name === 'string' ? err.name : '';
    const code = err.code;
    const message = typeof err.message === 'string' ? err.message : '';

    if (name === 'TimeoutError') return true;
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

    if (err.cause && typeof err.cause === 'object') {
      return check(err.cause);
    }

    return false;
  };

  return check(error);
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

    const configuredMode: LLMStructuredOutputMode =
      this.config.structuredOutputMode ??
      (this.config.enableJsonSchema !== false ? 'json_schema' : 'json_object');

    const executeRequest = async (mode: LLMStructuredOutputMode): Promise<OpenAICompletionResponse> => {
      const requestBody: Record<string, unknown> = {
        model,
        messages: [
          { role: 'system', content: input.systemPrompt },
          { role: 'user', content: input.userPrompt }
        ],
        temperature: input.temperature ?? 0.2,
        max_tokens: this.config.maxTokens ?? 8192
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
          let response: Response;
          let rawText: string;

          try {
            response = await fetch(url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${this.config.apiKey}`
              },
              body: JSON.stringify(requestBody),
              signal: AbortSignal.timeout(this.config.timeoutMs ?? 180_000)
            });

            rawText =
              typeof response.text === 'function'
                ? await response.text()
                : typeof (response as any).json === 'function'
                  ? JSON.stringify(await (response as any).json())
                  : '';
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
            if (response.status >= 500) {
              throw new ProviderError({
                provider: 'openai_compatible',
                code: 'AI_UNAVAILABLE',
                statusCode: 503,
                message: `LLM provider HTTP error: ${response.status}`,
                retryable: true
              });
            }

            const detail = extractSanitizedErrorDetail(rawText, response.status);
            throw new ProviderError({
              provider: 'openai_compatible',
              code: 'VALIDATION_ERROR',
              statusCode: 400,
              message: detail.message,
              retryable: false,
              cause: { isFormatError: detail.isFormatError, detail, rawText }
            });
          }

          try {
            return JSON.parse(rawText) as OpenAICompletionResponse;
          } catch (parseErr: unknown) {
            throw new ProviderError({
              provider: 'openai_compatible',
              code: 'AI_INVALID_OUTPUT',
              statusCode: 502,
              message: 'Invalid JSON response from LLM provider',
              retryable: false,
              cause: parseErr
            });
          }
        },
        {
          ...this.config.retryOptions,
          maxRetries: this.config.maxRetries ?? this.config.retryOptions?.maxRetries ?? 1
        }
      );
    };

    let rawData: OpenAICompletionResponse;
    try {
      rawData = await executeRequest(configuredMode);
    } catch (err: unknown) {
      if (
        configuredMode === 'json_schema' &&
        err instanceof ProviderError &&
        err.code === 'VALIDATION_ERROR' &&
        (err.cause as any)?.isFormatError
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

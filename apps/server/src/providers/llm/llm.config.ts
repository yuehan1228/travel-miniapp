import type { RetryOptions } from '../retry.js';

export type LLMStructuredOutputMode = 'json_schema' | 'json_object';

export interface LLMProviderConfig {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  operationModels?: Record<string, string>;
  structuredOutputMode?: LLMStructuredOutputMode;
  enableJsonSchema?: boolean;
  retryOptions?: RetryOptions;
}


import type { RetryOptions } from '../retry.js';

export type LLMStructuredOutputMode = 'json_schema' | 'json_object';
export type LLMReasoningEffort = 'low' | 'medium' | 'high';

export interface LLMProviderConfig {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  maxRetries?: number;
  maxTokens?: number;
  thinkingMode?: 'enabled' | 'disabled';
  reasoningEffort?: LLMReasoningEffort;
  operationModels?: Record<string, string>;
  structuredOutputMode?: LLMStructuredOutputMode;
  enableJsonSchema?: boolean;
  retryOptions?: RetryOptions;
}

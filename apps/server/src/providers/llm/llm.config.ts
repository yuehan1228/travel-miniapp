export interface LLMProviderConfig {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  operationModels?: Record<string, string>;
  enableJsonSchema?: boolean;
}


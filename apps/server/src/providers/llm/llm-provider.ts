import type { TSchema } from '@travel-miniapp/schemas';

export interface LLMUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface LLMStructuredInput<T = unknown> {
  operation?: string;
  systemPrompt: string;
  userPrompt: string;
  schema: TSchema | Record<string, unknown>;
  schemaName?: string;
  temperature?: number;
  model?: string;
}

export interface LLMStructuredOutput<T = unknown> {
  data: T;
  rawText: string;
  usage: LLMUsage;
  latencyMs: number;
  model: string;
}

export interface LLMProvider {
  generateStructured<T = unknown>(input: LLMStructuredInput<T>): Promise<LLMStructuredOutput<T>>;
}

export class StubLLMProvider implements LLMProvider {
  constructor(
    private readonly defaultHandler?: (input: LLMStructuredInput<any>) => Promise<any> | any
  ) {}

  async generateStructured<T = unknown>(input: LLMStructuredInput<T>): Promise<LLMStructuredOutput<T>> {
    const startTime = Date.now();
    let data: T;

    if (this.defaultHandler) {
      data = (await this.defaultHandler(input)) as T;
    } else {
      data = {} as T;
    }

    const rawText = JSON.stringify(data);
    const latencyMs = Math.max(1, Date.now() - startTime);

    return {
      data,
      rawText,
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        totalTokens: 150
      },
      latencyMs,
      model: input.model ?? 'stub-model'
    };
  }
}


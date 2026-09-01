import { desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client.js';
import {
  aiGenerationLogs,
  type AiGenerationLog,
  type NewAiGenerationLog
} from '../db/schema/ai-logs.js';
import { generateTraceId, hashPayload, maskSensitiveData } from './logger.js';

export interface CreateAiLogInput {
  traceId?: string;
  tripId?: string | null;
  jobId?: string | null;
  operation: string;
  provider: string;
  model: string;
  promptVersion: string;
  requestHash?: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
  latencyMs?: number | null;
  status: 'succeeded' | 'failed';
  errorCode?: string | null;
  contextSummary?: Record<string, unknown>;
}

export class AiLogRepository {
  constructor(private readonly db: DatabaseClient) {}

  async recordAiLog(input: CreateAiLogInput): Promise<AiGenerationLog> {
    const traceId = input.traceId || generateTraceId();
    const sanitizedContext = maskSensitiveData(input.contextSummary || {});
    const requestHash =
      input.requestHash || hashPayload({ operation: input.operation, context: sanitizedContext });

    const [record] = await this.db
      .insert(aiGenerationLogs)
      .values({
        traceId,
        tripId: input.tripId ?? null,
        jobId: input.jobId ?? null,
        operation: input.operation,
        provider: input.provider,
        model: input.model,
        promptVersion: input.promptVersion,
        requestHash,
        inputTokens: input.inputTokens ?? null,
        outputTokens: input.outputTokens ?? null,
        latencyMs: input.latencyMs ?? null,
        status: input.status,
        errorCode: input.errorCode ?? null,
        contextSummary: sanitizedContext,
        createdAt: new Date()
      })
      .returning();

    return record;
  }

  async findAiLogsByTripId(tripId: string, limit = 50): Promise<AiGenerationLog[]> {
    return this.db
      .select()
      .from(aiGenerationLogs)
      .where(eq(aiGenerationLogs.tripId, tripId))
      .orderBy(desc(aiGenerationLogs.createdAt))
      .limit(limit);
  }

  async findAiLogsByJobId(jobId: string): Promise<AiGenerationLog[]> {
    return this.db
      .select()
      .from(aiGenerationLogs)
      .where(eq(aiGenerationLogs.jobId, jobId))
      .orderBy(desc(aiGenerationLogs.createdAt));
  }

  async findAiLogsByTraceId(traceId: string): Promise<AiGenerationLog[]> {
    return this.db
      .select()
      .from(aiGenerationLogs)
      .where(eq(aiGenerationLogs.traceId, traceId))
      .orderBy(desc(aiGenerationLogs.createdAt));
  }
}


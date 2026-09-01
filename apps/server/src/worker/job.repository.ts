import { and, desc, eq, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client.js';
import {
  generationJobs,
  trips,
  type GenerationJob,
  type NewGenerationJob
} from '../db/schema.js';
import { AppError } from '../errors.js';

export interface CreateJobInput {
  tripId: string;
  requestedBy?: string | null;
  jobType?: 'generate' | 'regenerate_day' | 'replace_item' | 'adjust';
  payload?: Record<string, unknown>;
}

export interface ClaimJobOptions {
  lockTimeoutSeconds?: number;
  maxAttempts?: number;
}

export class JobRepository {
  constructor(private readonly db: DatabaseClient) {}

  /**
   * 创建生成任务并更新 Trip 状态为 queued
   * 若当前 Trip 已经存在活跃任务（queued 或 running），抛出 409 GENERATION_ALREADY_ACTIVE
   */
  async createJob(input: CreateJobInput): Promise<GenerationJob> {
    const jobType = input.jobType ?? 'generate';
    const payload = input.payload ?? {};

    // 1. 检查是否存在活跃任务
    const activeJob = await this.getActiveJobByTripId(input.tripId);
    if (activeJob) {
      throw new AppError(
        'GENERATION_ALREADY_ACTIVE',
        409,
        'A generation job is already active for this trip'
      );
    }

    try {
      const result = await this.db.transaction(async (tx) => {
        const [job] = await tx
          .insert(generationJobs)
          .values({
            tripId: input.tripId,
            requestedBy: input.requestedBy,
            jobType,
            payload,
            status: 'queued',
            stage: 'queued',
            progress: 0,
            attempts: 0,
            availableAt: new Date()
          })
          .returning();

        await tx
          .update(trips)
          .set({
            status: 'queued',
            updatedAt: new Date()
          })
          .where(eq(trips.id, input.tripId));

        return job;
      });

      return result;
    } catch (err: unknown) {
      if (err instanceof AppError) {
        throw err;
      }
      // 捕获 PostgreSQL partial unique index 冲突 (23505)
      const pgErr = err as { code?: string; message?: string };
      if (pgErr.code === '23505' || pgErr.message?.includes('generation_jobs_active_trip_idx')) {
        throw new AppError(
          'GENERATION_ALREADY_ACTIVE',
          409,
          'A generation job is already active for this trip'
        );
      }
      throw err;
    }
  }

  /**
   * 获取指定 Trip 当前的活跃任务（queued 或 running）
   */
  async getActiveJobByTripId(tripId: string): Promise<GenerationJob | null> {
    const [job] = await this.db
      .select()
      .from(generationJobs)
      .where(
        and(
          eq(generationJobs.tripId, tripId),
          inArray(generationJobs.status, ['queued', 'running'])
        )
      )
      .limit(1);

    return job || null;
  }

  /**
   * 获取指定 Trip 最新的生成任务（任意状态）
   */
  async getLatestJobByTripId(tripId: string): Promise<GenerationJob | null> {
    const [job] = await this.db
      .select()
      .from(generationJobs)
      .where(eq(generationJobs.tripId, tripId))
      .orderBy(desc(generationJobs.createdAt))
      .limit(1);

    return job || null;
  }

  /**
   * 根据 ID 查询任务
   */
  async getJobById(jobId: string): Promise<GenerationJob | null> {
    const [job] = await this.db
      .select()
      .from(generationJobs)
      .where(eq(generationJobs.id, jobId))
      .limit(1);

    return job || null;
  }

  /**
   * 领取下一个可执行的生成任务 (使用 FOR UPDATE SKIP LOCKED 实现安全并发拉取与崩溃任务恢复)
   */
  async claimNextJob(options: ClaimJobOptions = {}): Promise<GenerationJob | null> {
    const lockTimeoutSeconds = options.lockTimeoutSeconds ?? 120;
    const maxAttempts = options.maxAttempts ?? 2;
    const now = new Date();

    return await this.db.transaction(async (tx) => {
      // 查询 candidate 任务并加锁
      const candidateQuery = sql`
        SELECT * FROM ${generationJobs}
        WHERE (
          (${generationJobs.status} = 'queued' AND ${generationJobs.availableAt} <= ${now} AND ${generationJobs.attempts} < ${maxAttempts})
          OR
          (${generationJobs.status} = 'running' AND ${generationJobs.lockedAt} < ${new Date(now.getTime() - lockTimeoutSeconds * 1000)} AND ${generationJobs.attempts} < ${maxAttempts})
        )
        ORDER BY ${generationJobs.createdAt} ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      `;

      const candidateResult = await tx.execute(candidateQuery);
      const rows = candidateResult.rows as unknown as GenerationJob[];
      if (!rows || rows.length === 0) {
        return null;
      }

      const rawJob = rows[0] as any;
      const nextAttempts = (Number(rawJob.attempts) || 0) + 1;
      const startedAt = rawJob.started_at ? new Date(rawJob.started_at) : (rawJob.startedAt ?? now);

      const [claimedJob] = await tx
        .update(generationJobs)
        .set({
          status: 'running',
          stage: rawJob.stage === 'queued' ? 'parsing_requirements' : rawJob.stage,
          attempts: nextAttempts,
          lockedAt: now,
          startedAt,
          updatedAt: now
        })
        .where(eq(generationJobs.id, rawJob.id))
        .returning();

      if (claimedJob) {
        await tx
          .update(trips)
          .set({
            status: 'generating',
            updatedAt: now
          })
          .where(eq(trips.id, claimedJob.tripId));
      }

      return claimedJob || null;
    });
  }

  /**
   * 更新任务阶段与进度（保证进度单调推进）
   */
  async updateProgress(jobId: string, stage: string, progress: number): Promise<void> {
    const clampedProgress = Math.max(0, Math.min(100, Math.round(progress)));
    const now = new Date();

    await this.db
      .update(generationJobs)
      .set({
        stage,
        progress: sql`GREATEST(${generationJobs.progress}, ${clampedProgress})`,
        lockedAt: now,
        updatedAt: now
      })
      .where(eq(generationJobs.id, jobId));
  }

  /**
   * 刷新正在执行任务的锁定时间（心跳保活）
   */
  async touchLock(jobId: string): Promise<boolean> {
    const now = new Date();
    const result = await this.db
      .update(generationJobs)
      .set({
        lockedAt: now,
        updatedAt: now
      })
      .where(
        and(
          eq(generationJobs.id, jobId),
          eq(generationJobs.status, 'running')
        )
      )
      .returning();

    return result.length > 0;
  }

  /**
   * 标记任务完成并更新 Trip 状态为 ready
   */
  async completeJob(jobId: string, payload?: Record<string, unknown>): Promise<void> {
    const now = new Date();

    await this.db.transaction(async (tx) => {
      const [job] = await tx
        .update(generationJobs)
        .set({
          status: 'succeeded',
          stage: 'succeeded',
          progress: 100,
          payload: payload ? sql`${generationJobs.payload} || ${JSON.stringify(payload)}::jsonb` : undefined,
          finishedAt: now,
          updatedAt: now
        })
        .where(eq(generationJobs.id, jobId))
        .returning();

      if (job) {
        await tx
          .update(trips)
          .set({
            status: 'ready',
            updatedAt: now
          })
          .where(eq(trips.id, job.tripId));
      }
    });
  }

  /**
   * 标记任务失败并更新 Trip 状态为 failed
   */
  async failJob(
    jobId: string,
    error: { code: string; message: string }
  ): Promise<void> {
    const now = new Date();

    await this.db.transaction(async (tx) => {
      const [job] = await tx
        .update(generationJobs)
        .set({
          status: 'failed',
          stage: 'failed',
          errorCode: error.code,
          errorMessage: error.message,
          finishedAt: now,
          updatedAt: now
        })
        .where(eq(generationJobs.id, jobId))
        .returning();

      if (job) {
        await tx
          .update(trips)
          .set({
            status: 'failed',
            updatedAt: now
          })
          .where(eq(trips.id, job.tripId));
      }
    });
  }

  /**
   * 清理恢复超时超过最大尝试次数的遗留崩溃任务
   */
  async recoverStaleJobs(lockTimeoutSeconds = 120, maxAttempts = 2): Promise<number> {
    const now = new Date();
    const staleThreshold = new Date(now.getTime() - lockTimeoutSeconds * 1000);

    const staleExceededJobs = await this.db
      .select()
      .from(generationJobs)
      .where(
        and(
          eq(generationJobs.status, 'running'),
          lt(generationJobs.lockedAt, staleThreshold),
          sql`${generationJobs.attempts} >= ${maxAttempts}`
        )
      );

    for (const job of staleExceededJobs) {
      await this.failJob(job.id, {
        code: 'GENERATION_TIMEOUT',
        message: 'Generation job exceeded timeout and maximum retry attempts'
      });
    }

    return staleExceededJobs.length;
  }
}

import type { GenerationJob } from '../db/schema/generation-jobs.js';
import { AppError } from '../errors.js';
import { isRetryableError } from './generation-stage.js';
import type { ClaimJobOptions, JobRepository } from './job.repository.js';
import {
  runTripGenerationWorkflow,
  type TripGenerationWorkflowDependencies,
  type TripGenerationWorkflowResult
} from './trip-generation.workflow.js';

export interface GenerationWorkerOptions {
  lockTimeoutSeconds?: number;
  maxAttempts?: number;
}

export class GenerationWorker {
  constructor(
    private readonly dependencies: TripGenerationWorkflowDependencies,
    private readonly options: GenerationWorkerOptions = {}
  ) {}

  /**
   * 处理单个已领取的任务
   */
  async processJob(job: GenerationJob): Promise<TripGenerationWorkflowResult> {
    const jobRepo = this.dependencies.jobRepo;
    let heartbeatTimer: NodeJS.Timeout | null = null;

    if (jobRepo) {
      heartbeatTimer = setInterval(async () => {
        try {
          await jobRepo.touchLock(job.id);
        } catch (err: unknown) {
          console.error(`Failed to touch lock for job ${job.id}:`, err instanceof Error ? err.message : String(err));
        }
      }, 30_000);
      heartbeatTimer.unref();
    }

    try {
      return await runTripGenerationWorkflow(
        {
          tripId: job.tripId,
          jobId: job.id
        },
        this.dependencies
      );
    } catch (err: unknown) {
      if (jobRepo) {
        const anyErr = err as { code?: string; message?: string };
        const errorCode =
          anyErr.code ??
          (isRetryableError(err) ? 'PROVIDER_ERROR' : 'WORKFLOW_FAILED');
        const errorMessage = anyErr.message ?? 'Unknown generation error occurred';

        await jobRepo.failJob(job.id, {
          code: errorCode,
          message: errorMessage
        });
      }
      throw err;
    } finally {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
      }
    }
  }

  /**
   * 单次迭代：领取一个就绪任务并执行
   * 返回 true 表示处理了一个任务，false 表示队列为空或无任务可领取
   */
  async runOnce(): Promise<boolean> {
    const jobRepo = this.dependencies.jobRepo;
    if (!jobRepo) {
      throw new AppError('VALIDATION_ERROR', 500, 'JobRepository is required for worker');
    }

    const job = await jobRepo.claimNextJob({
      lockTimeoutSeconds: this.options.lockTimeoutSeconds,
      maxAttempts: this.options.maxAttempts
    });

    if (!job) {
      return false;
    }

    await this.processJob(job);
    return true;
  }
}


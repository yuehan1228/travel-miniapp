import type { GenerationWorker } from './worker.js';
import type { JobRepository } from './job.repository.js';

export interface WorkerLifecycleOptions {
  pollIntervalMs?: number;
  staleRecoveryIntervalMs?: number;
  lockTimeoutSeconds?: number;
  maxAttempts?: number;
  onError?: (err: unknown) => void;
}

export class WorkerLifecycleManager {
  private isRunning = false;
  private isProcessing = false;
  private pollTimer: NodeJS.Timeout | null = null;
  private recoveryTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly worker: GenerationWorker,
    private readonly jobRepo: JobRepository,
    private readonly options: WorkerLifecycleOptions = {}
  ) {}

  public isHealthy(): boolean {
    return this.isRunning;
  }

  public start(): void {
    if (this.isRunning) return;
    this.isRunning = true;

    const pollInterval = this.options.pollIntervalMs ?? 1500;
    const recoveryInterval = this.options.staleRecoveryIntervalMs ?? 60_000;
    const lockTimeout = this.options.lockTimeoutSeconds ?? 120;
    const maxAttempts = this.options.maxAttempts ?? 2;

    void this.jobRepo.recoverStaleJobs(lockTimeout, maxAttempts).catch((err) => {
      this.options.onError?.(err);
    });

    this.recoveryTimer = setInterval(() => {
      if (!this.isRunning) return;
      void this.jobRepo.recoverStaleJobs(lockTimeout, maxAttempts).catch((err) => {
        this.options.onError?.(err);
      });
    }, recoveryInterval);
    this.recoveryTimer.unref();

    const poll = async () => {
      if (!this.isRunning) return;

      this.isProcessing = true;
      try {
        let hasMore = true;
        while (hasMore && this.isRunning) {
          hasMore = await this.worker.runOnce();
        }
      } catch (err) {
        this.options.onError?.(err);
      } finally {
        this.isProcessing = false;
      }

      if (this.isRunning) {
        this.pollTimer = setTimeout(() => void poll(), pollInterval);
      }
    };

    void poll();
  }

  public async stop(timeoutMs = 10_000): Promise<void> {
    this.isRunning = false;

    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.recoveryTimer) {
      clearInterval(this.recoveryTimer);
      this.recoveryTimer = null;
    }

    const startWait = Date.now();
    while (this.isProcessing && Date.now() - startWait < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}


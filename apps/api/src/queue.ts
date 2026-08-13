import type { FastifyBaseLogger } from "fastify";
import type { ErrorGraphEventInput } from "@error-graph/shared";
import { QueueFullError } from "./errors.js";

export interface QueueJob {
  projectId: string;
  events: ErrorGraphEventInput[];
}

/**
 * A bounded, single-worker in-memory queue. `enqueue` returns immediately
 * (so ingestion can answer 202) while a lone worker drains jobs FIFO. The
 * queue is deliberately simple: accepted work can be lost on abrupt process
 * exit, a limitation documented in ARCHITECTURE.md.
 */
export class BoundedQueue {
  private items: QueueJob[] = [];
  private processing = false;
  private stopped = false;
  private idleResolvers: Array<() => void> = [];

  constructor(
    private readonly worker: (job: QueueJob) => Promise<void>,
    private readonly maxSize: number,
    private readonly logger: FastifyBaseLogger,
  ) {}

  get size(): number {
    return this.items.length;
  }

  get pending(): number {
    return this.items.length + (this.processing ? 1 : 0);
  }

  enqueue(job: QueueJob): void {
    if (this.stopped) throw new QueueFullError("Ingestion is shutting down");
    if (this.pending >= this.maxSize) throw new QueueFullError();
    this.items.push(job);
    void this.pump();
  }

  private async pump(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      while (this.items.length > 0) {
        const job = this.items.shift();
        if (!job) continue;
        try {
          await this.worker(job);
        } catch (error) {
          // A failed job must not kill the worker or leak details to clients.
          this.logger.error({ err: error }, "Incident processing failed");
        }
      }
    } finally {
      this.processing = false;
      this.notifyIdle();
    }
  }

  /** Resolves once every enqueued job has finished (successfully or not). */
  async drain(): Promise<void> {
    while (this.processing || this.items.length > 0) {
      await new Promise<void>((resolve) => this.idleResolvers.push(resolve));
    }
  }

  /** Stops accepting new jobs and waits for in-flight work to finish. */
  async stop(): Promise<void> {
    this.stopped = true;
    await this.drain();
  }

  private notifyIdle(): void {
    const resolvers = this.idleResolvers.splice(0);
    for (const resolve of resolvers) resolve();
  }
}

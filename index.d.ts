import type { Scheduler } from '@zakkster/lite-scheduler';

export interface LaneStats {
  priority: number;
  name: string;
  count: number;
  totalMs: number;
  lastMs: number;
  avgMs: number;
  p99Ms: number;
  maxMs: number;
  /** Tasks whose own duration exceeded budgetMs (single-task budget busts). */
  overruns: number;
  /** p99 task duration as a fraction of budgetMs. */
  utilization: number;
}

export interface SchedulerProfilerSnapshot {
  budgetMs: number;
  totalExecuted: number;
  totalOverruns: number;
  busiestLane: string | null;
  /** scheduler.stats().totalExecuted, for reconciliation; -1 if unavailable. */
  schedulerExecuted: number;
  lanes: LaneStats[];
}

export interface SchedulerProfilerOptions {
  /** Per-lane ring-buffer size (task-duration samples). Default 256. */
  capacity?: number;
  /** Frame budget in ms; should match the scheduler's config. Drives overruns + utilization. Default 10. */
  budgetMs?: number;
  /** Which Priority lanes to track. Default all five. */
  lanes?: number[];
}

export interface SchedulerProfiler {
  /** Instrumented schedule: wraps fn and forwards to the underlying scheduler. */
  schedule(fn: () => void, priority?: number): void;
  /** Wrap a task so it self-times into its lane. Reuse across schedule() calls to avoid per-call allocation. */
  wrap(fn: () => void, priority?: number): () => void;
  /** Per-lane stats, or null if the lane is not tracked. */
  lane(priority: number): LaneStats | null;
  /** Aggregate snapshot across all tracked lanes. */
  snapshot(): SchedulerProfilerSnapshot;
  /** Clear all per-lane buffers and counters. */
  reset(): void;
  /** Destroy per-lane buffers. After dispose, schedule() forwards untimed. */
  dispose(): void;
  readonly budgetMs: number;
  readonly tracked: number[];
}

/** Create a profiling facade over a lite-scheduler Scheduler. */
export declare function createSchedulerProfiler(scheduler: Scheduler, options?: SchedulerProfilerOptions): SchedulerProfiler;

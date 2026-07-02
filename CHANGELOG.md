# Changelog

All notable changes to `@zakkster/lite-profiler-scheduler` are documented here.
This project adheres to [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-06-30

Initial release. A profiling facade for `@zakkster/lite-scheduler`.

### Added
- `createSchedulerProfiler(scheduler, options?)` factory returning a profiling facade over a `Scheduler`.
- `schedule(fn, priority?)` -- instrumented enqueue: wraps the task, times it, and forwards to the underlying scheduler.
- `wrap(fn, priority?)` -- returns a self-timing task you can schedule yourself; reuse it across `schedule()` calls to avoid per-call allocation.
- `lane(priority)` -- per-lane `LaneStats`: `count`, `totalMs`, `avgMs`, `p99Ms`, `maxMs`, `lastMs`, `overruns`, `utilization`.
- `snapshot()` -- aggregate across all tracked lanes, including `busiestLane` and `schedulerExecuted` (from the scheduler's own `stats()`) for reconciliation.
- `reset()` and `dispose()`.
- `budgetMs` and `tracked` accessors.
- `capacity`, `budgetMs`, and `lanes` options.

### Design notes
- **Public surface only.** The profiler never touches scheduler internals and never monkeypatches. It measures by wrapping the function handed to `schedule()` -- the one public seam where a task's execution can be timed.
- **Overruns are deterministic.** An overrun is a task whose own duration exceeds `budgetMs` (a single-task budget bust), attributed to the exact lane. The scheduler's `shouldYield()` is deliberately *not* used for attribution: once a flush blows its budget, `shouldYield()` stays true across the catch-up flushes, so it flags the whole backlog rather than the culprit.
- **Zero-GC measurement.** Timing and recording allocate nothing (samples land in pre-allocated `lite-ring-buffer` ring buffers). `schedule()` allocates one wrapper closure per call; `wrap()` once and reuse for hot, repeatedly-scheduled tasks to make even that allocation-free.

/**
 * @zakkster/lite-profiler-scheduler
 *
 * Profiles a @zakkster/lite-scheduler instance's priority lanes through its
 * PUBLIC surface only -- no private fields, no monkeypatching. You route tasks
 * through the facade; it wraps the function you hand to schedule(), times it,
 * and attributes the duration to the task's lane. Per-lane distributions
 * (avg/p99/max task time, count, total) ride on @zakkster/lite-ring-buffer +
 * @zakkster/lite-stats-math. An overrun is a task whose OWN duration exceeds the
 * frame budget -- a single-task budget bust, cleanly attributable.
 *
 * Note on the scheduler's shouldYield(): it is intentionally NOT used for
 * overrun attribution. Once a flush blows its budget, shouldYield() stays true
 * across the catch-up flushes, so it flags the whole backlog rather than the
 * task that crossed the deadline. Duration-vs-budget is deterministic instead.
 *
 * Copyright (c) Zahary Shinikchiev <shinikchiev@yahoo.com>
 * MIT License.
 */

import {Priority} from '@zakkster/lite-scheduler';
import {RingBuffer} from '@zakkster/lite-ring-buffer';
import {StatsMath} from '@zakkster/lite-stats-math';

const LANE_NAME = ['immediate', 'userInput', 'normal', 'background', 'idle'];
const ALL_LANES = [0, 1, 2, 3, 4];

function clampLane(p) {
    return (p === 0 || p === 1 || p === 2 || p === 3 || p === 4) ? p : Priority.Normal;
}

/**
 * Create a profiling facade over a lite-scheduler Scheduler.
 * @param {import('@zakkster/lite-scheduler').Scheduler} scheduler
 * @param {object} [options]
 * @param {number}   [options.capacity=256] per-lane ring-buffer size (task-duration samples)
 * @param {number}   [options.budgetMs=10]  frame budget; should match the scheduler's config. Drives overruns + utilization.
 * @param {number[]} [options.lanes]         which Priority lanes to track. Default all five.
 */
export function createSchedulerProfiler(scheduler, options = {}) {
    if (!scheduler || typeof scheduler.schedule !== 'function') {
        throw new TypeError('createSchedulerProfiler: a lite-scheduler Scheduler instance is required');
    }
    const capacity = options.capacity ?? 256;
    const budgetMs = options.budgetMs ?? 10;
    const tracked = options.lanes ? options.lanes.slice() : ALL_LANES.slice();

    const math = new StatsMath(capacity);
    const out = {avg: 0, min: 0, max: 0, p01: 0, p99: 0};

    const lanes = Object.create(null);
    for (let i = 0; i < tracked.length; i++) {
        const id = tracked[i];
        lanes[id] = {
            id,
            name: LANE_NAME[id] || ('lane' + id),
            buf: new RingBuffer(capacity),
            count: 0,
            totalMs: 0,
            overruns: 0,
            lastMs: 0
        };
    }

    let disposed = false;

    function record(id, dt) {
        const L = lanes[id];
        if (!L) return;                  // untracked lane: timed but not recorded
        L.buf.push(dt);
        L.count++;
        L.totalMs += dt;
        L.lastMs = dt;
        if (dt > budgetMs) L.overruns++;
    }

    /** Wrap a task so it self-times into its lane. Reuse a wrapped task across many schedule() calls to avoid per-call allocation. */
    function wrap(fn, priority = Priority.Normal) {
        if (disposed) return fn;
        const id = clampLane(priority);
        return function profiledTask() {
            const t0 = performance.now();
            try {
                fn();
            } finally {
                record(id, performance.now() - t0);
            }
        };
    }

    /** Instrumented schedule: wraps fn and forwards to the underlying scheduler. */
    function schedule(fn, priority) {
        if (disposed) {
            scheduler.schedule(fn, priority);
            return;
        }
        scheduler.schedule(wrap(fn, priority), priority);
    }

    /** Per-lane stats snapshot, or null if the lane is not tracked. */
    function lane(priority) {
        const L = lanes[priority];
        if (!L) return null;
        if (L.buf.count > 0) math.compute(L.buf, out);
        else {
            out.avg = 0;
            out.p99 = 0;
            out.max = 0;
        }
        return {
            priority: L.id,
            name: L.name,
            count: L.count,
            totalMs: L.totalMs,
            lastMs: L.lastMs,
            avgMs: out.avg,
            p99Ms: out.p99,
            maxMs: out.max,
            overruns: L.overruns,
            utilization: budgetMs > 0 ? out.p99 / budgetMs : 0
        };
    }

    /** Aggregate snapshot across all tracked lanes. */
    function snapshot() {
        const arr = [];
        let totalExecuted = 0, totalOverruns = 0, busiest = null;
        for (let i = 0; i < tracked.length; i++) {
            const s = lane(tracked[i]);
            arr.push(s);
            totalExecuted += s.count;
            totalOverruns += s.overruns;
            if (!busiest || s.totalMs > busiest.totalMs) busiest = s;
        }
        let schedulerExecuted = -1;
        if (typeof scheduler.stats === 'function') schedulerExecuted = scheduler.stats().totalExecuted;
        return {
            budgetMs,
            totalExecuted,
            totalOverruns,
            busiestLane: busiest ? busiest.name : null,
            schedulerExecuted,
            lanes: arr
        };
    }

    /** Clear all per-lane buffers and counters. */
    function reset() {
        for (let i = 0; i < tracked.length; i++) {
            const L = lanes[tracked[i]];
            L.buf.reset();
            L.count = 0;
            L.totalMs = 0;
            L.overruns = 0;
            L.lastMs = 0;
        }
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        for (let i = 0; i < tracked.length; i++) lanes[tracked[i]].buf.destroy();
        if (typeof math.destroy === 'function') math.destroy();
    }

    return {
        schedule, wrap, lane, snapshot, reset, dispose,
        get budgetMs() {
            return budgetMs;
        },
        get tracked() {
            return tracked.slice();
        }
    };
}

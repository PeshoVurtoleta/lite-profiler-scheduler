import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createScheduler, Priority } from '@zakkster/lite-scheduler';
import { createSchedulerProfiler } from '../index.js';

function busy(ms) { const t = performance.now(); while (performance.now() - t < ms) { /* spin */ } }
function drain(s, timeout = 3000) {
  return new Promise((res, rej) => {
    const start = Date.now();
    const tick = () => { if (!s.isBusy()) return res(); if (Date.now() - start > timeout) return rej(new Error('drain timeout')); setTimeout(tick, 1); };
    setTimeout(tick, 1);
  });
}

describe('lane profiling', () => {
  it('requires a Scheduler instance', () => {
    assert.throws(() => createSchedulerProfiler(null), TypeError);
    assert.throws(() => createSchedulerProfiler({}), TypeError);
  });

  it('times tasks and attributes them to their lane', async () => {
    const s = createScheduler({ budgetMs: 50 });
    const p = createSchedulerProfiler(s, { budgetMs: 50, capacity: 64 });
    for (let i = 0; i < 5; i++) p.schedule(() => busy(2), Priority.Normal);
    p.schedule(() => busy(1), Priority.Background);
    await drain(s);

    const normal = p.lane(Priority.Normal);
    assert.equal(normal.count, 5);
    assert.equal(normal.name, 'normal');
    assert.ok(normal.avgMs >= 1 && normal.avgMs <= 8, `avg ${normal.avgMs}`);
    assert.ok(normal.maxMs >= 1.5, `max ${normal.maxMs}`);
    assert.ok(normal.totalMs >= 8, `total ${normal.totalMs}`);

    assert.equal(p.lane(Priority.Background).count, 1);
    assert.equal(p.lane(Priority.Idle).count, 0);
    p.dispose(); s.destroy();
  });

  it('snapshot reconciles with the scheduler total and names the busiest lane', async () => {
    const s = createScheduler({ budgetMs: 50 });
    const p = createSchedulerProfiler(s, { budgetMs: 50 });
    for (let i = 0; i < 4; i++) p.schedule(() => busy(1), Priority.UserInput);
    await drain(s);

    const snap = p.snapshot();
    assert.equal(snap.totalExecuted, 4);
    assert.equal(snap.schedulerExecuted, 4);     // all scheduling went through the facade
    assert.equal(snap.busiestLane, 'userInput');
    assert.equal(snap.totalOverruns, 0);
    p.dispose(); s.destroy();
  });
});

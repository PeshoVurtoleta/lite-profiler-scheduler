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

describe('lifecycle', () => {
  it('wrap() can be reused across many schedule calls (no per-call closure)', async () => {
    const s = createScheduler({ budgetMs: 50 });
    const p = createSchedulerProfiler(s, { budgetMs: 50 });
    let runs = 0;
    const task = p.wrap(() => { runs++; busy(0.5); }, Priority.Normal);
    s.schedule(task, Priority.Normal);
    s.schedule(task, Priority.Normal);
    s.schedule(task, Priority.Normal);
    await drain(s);
    assert.equal(runs, 3);
    assert.equal(p.lane(Priority.Normal).count, 3);
    p.dispose(); s.destroy();
  });

  it('reset() clears counters and buffers', async () => {
    const s = createScheduler({ budgetMs: 50 });
    const p = createSchedulerProfiler(s, { budgetMs: 50 });
    for (let i = 0; i < 3; i++) p.schedule(() => busy(1), Priority.Normal);
    await drain(s);
    assert.equal(p.lane(Priority.Normal).count, 3);
    p.reset();
    const n = p.lane(Priority.Normal);
    assert.equal(n.count, 0);
    assert.equal(n.totalMs, 0);
    assert.equal(n.avgMs, 0);
    p.dispose(); s.destroy();
  });

  it('dispose() is idempotent and schedule() still runs tasks afterwards (untimed)', async () => {
    const s = createScheduler({ budgetMs: 50 });
    const p = createSchedulerProfiler(s, { budgetMs: 50 });
    assert.doesNotThrow(() => { p.dispose(); p.dispose(); });
    let ran = false;
    p.schedule(() => { ran = true; }, Priority.Normal);
    await drain(s);
    assert.equal(ran, true);
    s.destroy();
  });

  it('tracks only the configured lanes', async () => {
    const s = createScheduler({ budgetMs: 50 });
    const p = createSchedulerProfiler(s, { lanes: [Priority.UserInput], budgetMs: 50 });
    p.schedule(() => busy(1), Priority.UserInput);
    p.schedule(() => busy(1), Priority.Normal);   // not tracked -> timed but dropped
    await drain(s);
    assert.equal(p.lane(Priority.UserInput).count, 1);
    assert.equal(p.lane(Priority.Normal), null);
    assert.deepEqual(p.tracked, [Priority.UserInput]);
    p.dispose(); s.destroy();
  });
});

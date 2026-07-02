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

describe('overrun detection (single-task budget busts)', () => {
  it('flags tasks whose duration exceeds budgetMs, attributed to the right lane', async () => {
    const s = createScheduler({ budgetMs: 5 });
    const p = createSchedulerProfiler(s, { budgetMs: 5, capacity: 32 });
    p.schedule(() => busy(1), Priority.Normal);     // under
    p.schedule(() => busy(8), Priority.Normal);     // over -> overrun (normal)
    p.schedule(() => busy(1), Priority.Normal);     // under
    p.schedule(() => busy(9), Priority.Background); // over -> overrun (background)
    await drain(s);

    const normal = p.lane(Priority.Normal);
    assert.equal(normal.count, 3);
    assert.equal(normal.overruns, 1, 'one Normal task busted the 5ms budget');

    const bg = p.lane(Priority.Background);
    assert.equal(bg.overruns, 1, 'background bust attributed correctly');

    const snap = p.snapshot();
    assert.equal(snap.totalOverruns, 2);
    assert.ok(normal.utilization > 1, `p99 should exceed the budget; util=${normal.utilization}`);
    p.dispose(); s.destroy();
  });

  it('reports no overruns when every task fits the budget', async () => {
    const s = createScheduler({ budgetMs: 20 });
    const p = createSchedulerProfiler(s, { budgetMs: 20 });
    for (let i = 0; i < 6; i++) p.schedule(() => busy(1), Priority.Normal);
    await drain(s);
    assert.equal(p.snapshot().totalOverruns, 0);
    assert.ok(p.lane(Priority.Normal).utilization < 1);
    p.dispose(); s.destroy();
  });
});

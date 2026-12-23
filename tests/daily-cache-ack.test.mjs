import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as flush} from 'node:timers/promises';
import {changedNutrition, dailyRead, forgetDailyReads, freshDaily} from '../frontend/src/lib/dailyNutritionCache.ts';

const first = 'diary:2026-03-19', second = 'diary:2026-03-20';
const receipt = Object.freeze({date: first.slice(6), entries: [], completed: true});
function gated() {
  const calls = [];
  const read = signal => new Promise((resolve, reject) => {
    calls.push({signal, resolve, reject});
    signal.addEventListener('abort', () => reject(signal.reason), {once:true});
  });
  return {calls, read};
}
function load(key, network, signal = new AbortController().signal, force = false) {
  return dailyRead(key, signal, network.read, data => data.date === key.slice(6), 60_000, force);
}

for (const mutation of [first, 'diary:*']) {
  test('acknowledged receipt releases its pending date read before a stalled GET: '+mutation, async () => {
    forgetDailyReads();
    const stalled = gated(), other = gated();
    const a = load(first, stalled), b = load(first, stalled);
    const different = load(second, other);
    let completed = 0;
    for (const p of [a,b]) p.then(() => completed++);
    await flush();
    assert.equal(stalled.calls.length, 1);
    changedNutrition(mutation, receipt);
    await flush();
    assert.equal(freshDaily(first), receipt);
    assert.equal(other.calls[0].signal.aborted, false, 'no receipt for another day');
    assert.equal(stalled.calls[0].signal.aborted, true, 'obsolete physical GET still runs');
    assert.equal(completed, 2, 'two callers should receive the receipt without a network response');
    assert.deepEqual(await Promise.all([a,b]), [receipt, receipt]);
    assert.equal(stalled.calls.length, 1, 'no replacement GET or write replay');
    const otherResult = {date:second.slice(6)};
    other.calls[0].resolve(otherResult);
    await flush();
    if (mutation==='diary:*') other.calls[1].resolve(otherResult);
    assert.equal(await different, otherResult);
  });
}

test('consumer abort leaves a shared normal GET alive and a receipt does not cancel forced refresh', async () => {
  forgetDailyReads();
  const controller = new AbortController(), norm = gated(), forced = gated();
  const a = load(first, norm, controller.signal), b = load(first, norm);
  const c = load(first, forced, undefined, true);
  await flush();
  controller.abort();
  await assert.rejects(a, {name:'AbortError'});
  assert.equal(norm.calls.length, 1);
  assert.equal(norm.calls[0].signal.aborted, false);
  changedNutrition(first, receipt);
  await flush();
  assert.equal(forced.calls[0].signal.aborted, false);
  norm.calls[0].resolve({date:first.slice(6)});
  assert.equal(await b, receipt);
  forced.calls[0].resolve({date:first.slice(6)});
  await flush();
  assert.equal(forced.calls.length, 2, 'preserve explicit-refresh semantics');
  const current = {...receipt, source:'explicit refresh'};
  forced.calls[1].resolve(current);
  assert.equal(await c, current);
});

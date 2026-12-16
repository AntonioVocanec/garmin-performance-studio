import assert from 'node:assert/strict';
import test from 'node:test';
import { assess, ids } from '../frontend/src/healthStatus/model.ts';

// 28 days before this date falls on the European autumn clock change.
const date = age => new Date(Date.UTC(2026, 10, 22 - age)).toISOString().slice(0, 10);
const night = (age, values) => ({
  date: date(age),
  values: { heart: null, hrv: null, respiration: null, temperature: null, oxygen: null, ...values },
});
const history = length => Array.from({ length }, (_, i) => night(i + 1, { heart: 41 + i }));

test('only prior 28 calendar days contribute, regardless of order, with inclusive nearest ranks', () => {
  const prior = [...history(28), night(29, { heart: 115 }), night(-1, { heart: 120 })].reverse();
  for (const [value, status] of [[41, 'low'], [42, 'within'], [67, 'within'], [68, 'high']]) {
    const nights = [night(0, { heart: value }), ...prior];
    assert.deepEqual(assess(nights, date(0), 'heart'), { value, low: 42, high: 67, count: 28, status });
  }
});

test('calibration depends on 21 valid prior nights per metric, without filling gaps from older days', () => {
  const nights = [night(0, { heart: 58, hrv: 55 }), ...history(20), night(29, { heart: 50 })];
  assert.deepEqual(assess(nights, date(0), 'heart'),
    { value: 58, low: null, high: null, count: 20, status: 'calibrating' });
  nights.push(night(28, { heart: 61 }));
  assert.deepEqual(assess(nights, date(0), 'heart'),
    { value: 58, low: 42, high: 60, count: 21, status: 'within' });
  assert.equal(assess(nights, date(0), 'hrv').status, 'calibrating');
  assert.deepEqual(assess(nights, date(0), 'oxygen'),
    { value: null, low: null, high: null, count: 0, status: 'missing' });
});

test('duplicate readings count once and conflicting readings never depend on input order', () => {
  const nights = [...history(22), night(1, { heart: 41 }), night(2, { heart: 59 }),
    night(2, { heart: 42 }), night(3, { heart: null }), night(0, { heart: 48 }), night(0, { heart: 49 })];
  for (const rows of [nights, nights.toReversed()]) {
    assert.deepEqual(assess(rows, date(0), 'heart'),
      { value: null, low: 43, high: 61, count: 21, status: 'missing' });
  }
});

test('missing selected night keeps the historical range without substituting the latest value', () => {
  assert.deepEqual(assess(history(28), date(0), 'heart'),
    { value: null, low: 42, high: 67, count: 28, status: 'missing' });
});

test('accepts signed temperature deviations, including zero, and handles constant ranges', () => {
  const prior = history(28).map(row => ({ ...row, values: { ...row.values, temperature: 0 } }));
  for (const [value, status] of [[-0.1, 'low'], [0, 'within'], [0.1, 'high']]) {
    assert.deepEqual(assess([...prior, night(0, { temperature: value })], date(0), 'temperature'),
      { value, low: 0, high: 0, count: 28, status });
  }
});

test('rejects invalid measurements in both current and prior nights', () => {
  for (const id of ids) {
    const invalid = [NaN, Infinity, -Infinity, '48', false, null, undefined];
    if (id !== 'temperature') invalid.push(-1, 0);
    if (id === 'oxygen') invalid.push(101);
    for (const value of invalid) {
      const rows = [night(0, { [id]: value }), night(1, { [id]: value })];
      assert.deepEqual(assess(rows, date(0), id),
        { value: null, low: null, high: null, count: 0, status: 'missing' });
    }
  }
  assert.equal(assess([night(0, { oxygen: 100 })], date(0), 'oxygen').value, 100);
});

test('rejects impossible dates instead of normalizing them into adjacent months', () => {
  const nights = ['2026-02-29', '2026-02-30', '2026-02-31', '2026-2-28', 'bad', '2026-02-28']
    .map(day => ({ ...night(0, { respiration: 14.2 }), date: day }));
  assert.equal(assess(nights, '2026-03-05', 'respiration').count, 1);
  assert.equal(assess(nights, '2026-02-29', 'respiration').status, 'missing');
});

const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const { load } = require('../tooling/module-dev/load-test-module.cjs');
const { historyPeriod } = load(path.resolve(__dirname, '../modules/fitness/history-filter.ts'));
test('count and minutes include only matching unique actual workouts and both boundaries', () => {
  const today = '2026-12-20';
  const first = { id: 'a', date: '2026-12-01', status: 'completed', duration: 40, actualDuration: 25, workoutType: '有氧' };
  const items = [first, first, { ...first, id: 'b', date: today, status: 'partial' },
    { ...first, id: 'c', status: 'planned' }, { ...first, id: 'd', status: 'skipped' },
    { ...first, id: 'e', workoutType: '力量' }];
  const result = historyPeriod(items, today, first.date, today, '有氧');
  assert.equal(result.count, 2);
  assert.equal(result.minutes, 50);
  assert.equal(historyPeriod(items, today, today, today, '有氧').count, 1);
  assert.equal(historyPeriod(items, today, '', '', '').count, 3);
});

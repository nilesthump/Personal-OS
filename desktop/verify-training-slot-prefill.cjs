const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const { load } = require('../tooling/module-dev/load-test-module.cjs');
const { slotPrefill } = load(path.resolve(__dirname, '../modules/fitness/slot-prefill.ts'));
const { validateWorkoutPlacement } = load(path.resolve(__dirname, '../modules/fitness/training-coach.ts'));
test('the prefill fits the slot and a later scheduling conflict still blocks placement', () => {
  const slot = { date: '2026-12-21', startTime: '16:00', endTime: '17:00', minutes: 60 };
  const plan = slotPrefill(slot, 90);
  assert.equal(plan.date, slot.date);
  assert.equal(plan.startTime, slot.startTime);
  assert.equal(plan.duration, 60);
  assert.equal(slotPrefill(slot, 30).duration, 30);
  const now = new Date('2026-12-20T09:00:00+08:00');
  assert.equal(validateWorkoutPlacement(plan, [], now), '');
  assert.ok(validateWorkoutPlacement(plan, [{ ...slot, id: 'new', title: '合成占用' }], now));
});

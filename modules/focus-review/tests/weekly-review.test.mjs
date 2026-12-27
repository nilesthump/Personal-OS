import assert from 'node:assert/strict';
import test from 'node:test';
import { readReviewWeek } from '../week.ts';
import { DatabaseSync } from 'node:sqlite';
import { FocusReviewStore } from '../main.cjs';

test('read once per calendar day across the year, sum before rounding', async () => {
  const dates = [];
  const result = await readReviewWeek('2030-01-02', async date => {
    dates.push(date);
    return { date, scheduledBlocks: 2, completedBlocks: 1, confirmedTasks: 1,
      focusSeconds: dates.length <= 2 ? 35 : 0, hasFocusRecord: dates.length <= 3,
      planSource: dates.length === 2 ? 'reconstructed' : 'snapshot' };
  });
  assert.equal(dates[0], '2029-12-31');
  assert.equal(dates[6], '2030-01-06');
  assert.equal(new Set(dates).size, 7);
  assert.equal(result.days[1].planSource, 'reconstructed');
  assert.equal(result.planned, 14);
  assert.equal(result.completed, 7);
  assert.equal(result.seconds, 70);
  assert.equal(result.recordedDays, 3);
});

test('an actual zero-second interval differs from no execution record', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE activity_segments(session_id,started_at,ended_at);
    CREATE TABLE activity_sessions(id,status);
    INSERT INTO activity_sessions VALUES ('a','completed');
    INSERT INTO activity_segments VALUES ('a','2030-01-01T16:00:00Z','2030-01-01T16:00:00Z');`);
  const store = new FocusReviewStore(db, {}, null, () => true);
  assert.equal(store.hasFocusRecord('2030-01-01'), false);
  assert.equal(store.hasFocusRecord('2030-01-02'), true);
  assert.equal(store.hasFocusRecord('2030-01-03'), false);
});

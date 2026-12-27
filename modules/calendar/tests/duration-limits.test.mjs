import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuickEvent } from '../quick-parse.ts';

test('explicit short or long durations never select the default hour', () => {
  const parse = text => parseQuickEvent('明天上午10点写程序' + text, '2024-03-05');
  for (const token of ['0分钟', '3分钟', '4分钟', '481分钟', '9小时', '5.5分钟', '-20分钟']) {
    const event = parse(token);
    assert.match(event.error, /5 至 480/);
    assert.equal(event.endTime, undefined);
    assert.equal(event.matched.duration, token);
  }
  for (const [input, end] of [['5分钟', '10:05'], ['480分钟', '18:00'], ['30分钟', '10:30'], ['', '11:00']]) {
    assert.equal(parse(input).endTime, end);
  }
});

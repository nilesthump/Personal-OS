const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const { load } = require('../tooling/module-dev/load-test-module.cjs');
const { remainingChoices, finishChoice } = load(path.resolve(__dirname, '../modules/personal-tools/picker-round.ts'));
test('draws are unique within a list, animation previews do not consume choices', () => {
  const list = { id: 'one', options: ['甲','乙','丙'] };
  const other = { ...list, id: 'two' };
  let rounds = {};
  const final = [];
  for (let i = 0; i < 3; i++) {
    for (let tick = 0; tick < 8; tick++) assert.equal(remainingChoices(list, rounds).length, 3 - i);
    const result = remainingChoices(list, rounds)[0];
    final.push(result);
    rounds = finishChoice(list, rounds, result);
  }
  assert.deepEqual(final, list.options);
  assert.equal(remainingChoices(list, rounds).length, 0);
  assert.equal(remainingChoices(other, rounds).length, 3);
  assert.equal(remainingChoices(list, {}).length, 3);
  assert.equal(remainingChoices({ ...list, options: ['甲','乙'] }, rounds).length, 2);
});

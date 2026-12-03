import test from 'node:test';
import assert from 'node:assert/strict';
import { tally, pickTotd, chicagoDay } from './scoreboard.js';

test('tally counts wins from verified votes', () => {
  const s = tally([{ g: 3, h: 1 }, { g: 0, h: 2 }, { g: 2, h: 2 }, { g: null, h: null }, { g: 5, h: 0 }]);
  assert.deepEqual(s, { grok_wins: 2, human_wins: 1, ties: 1, unvoted: 1, grok_votes: 10, human_votes: 5, threads: 5 });
});
test('Thread of the Day is stable for a day and rotates', () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, approved_at: i, g: i, h: 0, l: 0, n: 0 }));
  const a = pickTotd(rows, '2026-12-03'), b = pickTotd(rows, '2026-12-03'), c = pickTotd(rows, '2026-12-04');
  assert.equal(a.id, b.id); assert.notEqual(a.id, c.id);
  assert.ok(a.id > 6, 'only the top 14 are eligible');
  assert.equal(pickTotd([], '2026-12-03'), null);
});
test('chicagoDay uses Central time', () => {
  assert.equal(chicagoDay(new Date('2026-12-04T03:00:00Z')), '2026-12-03');
  assert.equal(chicagoDay(new Date('2026-12-04T07:00:00Z')), '2026-12-04');
});

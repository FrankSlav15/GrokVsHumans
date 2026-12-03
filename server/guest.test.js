import test from 'node:test';
import assert from 'node:assert/strict';
import { testD1 } from './test-d1.js';
import { parseGuestVote, guestVote, canMerge, mergeGuestStmts, GUEST_COOKIE } from './guest.js';
import { MIN_AGE_WRITE } from './lib.js';

const T = 1796000000;
function env() {
  const DB = testD1();
  DB.db.exec(`INSERT INTO posts (id, grok_tweet_id, status, fetched_at, approved_at) VALUES (1, 'g1', 'approved', ${T}, ${T}), (2, 'g2', 'pending', ${T}, NULL);
    INSERT INTO users (x_id, handle, created_at, last_login, x_created_at) VALUES ('42', 'a', ${T}, ${T}, ${T - 10 * 86400});
    INSERT INTO votes (item_type, item_id, x_id, choice, created_at, updated_at) VALUES ('post', '9', '42', 'human', ${T}, ${T});`);
  return { DB };
}
const req = (body, { cookie = '', ip = '1.2.3.4' } = {}) => new Request('https://grokvshumans.com/api/vote',
  { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, 'CF-Connecting-IP': ip }, body: JSON.stringify(body) });
const cookieOf = res => (res.headers.get('Set-Cookie') || '').split(';')[0];

test('parseGuestVote: posts only, valid choices', () => {
  assert.deepEqual(parseGuestVote({ type: 'post', id: '12', choice: 'grok' }), { id: '12', choice: 'grok' });
  assert.deepEqual(parseGuestVote({ type: 'post', id: 12, choice: null }), { id: '12', choice: null });
  assert.equal(parseGuestVote({ type: 'battle', id: '12', choice: 'grok' }), null);
  assert.equal(parseGuestVote({ type: 'post', id: '1;drop', choice: 'grok' }), null);
  assert.equal(parseGuestVote({ type: 'post', id: '1', choice: 'both' }), null);
});

test('guest vote: sets a cookie, counts separately, can change and remove', async () => {
  const e = env();
  let r = await guestVote(e, req({ type: 'post', id: '1', choice: 'grok' }), { type: 'post', id: '1', choice: 'grok' });
  assert.equal(r.status, 200);
  const c = cookieOf(r); assert.ok(c.startsWith(GUEST_COOKIE + '='));
  assert.match(r.headers.get('Set-Cookie'), /HttpOnly/);
  let d = await r.json(); assert.deepEqual(d.guest_votes, { grok: 1, human: 0 }); assert.equal(d.mine, 'grok');
  r = await guestVote(e, req({}, { cookie: c }), { type: 'post', id: '1', choice: 'human' });
  assert.equal(r.headers.get('Set-Cookie'), null);
  d = await r.json(); assert.deepEqual(d.guest_votes, { grok: 0, human: 1 });
  r = await guestVote(e, req({}, { cookie: c }), { type: 'post', id: '1', choice: null });
  d = await r.json(); assert.deepEqual(d.guest_votes, { grok: 0, human: 0 });
  assert.equal(e.DB.db.prepare('SELECT COUNT(*) n FROM votes').get().n, 1, 'verified votes untouched');
});

test('guest vote: unapproved post and battles refused', async () => {
  const e = env();
  assert.equal((await guestVote(e, req({}), { type: 'post', id: '2', choice: 'grok' })).status, 404);
  assert.equal((await guestVote(e, req({}), { type: 'battle', id: 'b1', choice: 'grok' })).status, 401);
});

test('guest vote: rate limited per browser', async () => {
  const e = env(); let c = '';
  for (let i = 0; i < 60; i++) {
    const r = await guestVote(e, req({}, { cookie: c }), { type: 'post', id: '1', choice: i % 2 ? 'grok' : 'human' });
    assert.equal(r.status, 200); c ||= cookieOf(r);
  }
  assert.equal((await guestVote(e, req({}, { cookie: c }), { type: 'post', id: '1', choice: 'grok' })).status, 429);
});

test('merge on sign-in: guest votes become verified, an existing vote wins, guest rows deleted', async () => {
  const e = env();
  e.DB.db.exec(`INSERT INTO posts (id, grok_tweet_id, status, fetched_at, approved_at) VALUES (9, 'g9', 'approved', ${T}, ${T})`);
  const r = await guestVote(e, req({}), { type: 'post', id: '1', choice: 'grok' }); const c = cookieOf(r);
  const tok = c.split('=')[1];
  await guestVote(e, req({}, { cookie: c }), { type: 'post', id: '9', choice: 'grok' });
  await e.DB.batch(await mergeGuestStmts(e, tok, '42'));
  const v = e.DB.db.prepare("SELECT item_id, choice FROM votes WHERE x_id='42' ORDER BY item_id").all().map(r => r.item_id + ':' + r.choice);
  assert.deepEqual(v, ['1:grok', '9:human']);
  assert.equal(e.DB.db.prepare('SELECT COUNT(*) n FROM guest_votes').get().n, 0);
});

test('canMerge: X accounts younger than the write minimum keep guest votes', () => {
  assert.equal(canMerge(T - MIN_AGE_WRITE, T), true);
  assert.equal(canMerge(T - MIN_AGE_WRITE + 1, T), false);
  assert.equal(canMerge(null, T), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { testD1 } from './test-d1.js';
import { parseRef, referee, runRefs, REF_MODEL } from './ref.js';
import { guestVote } from './guest.js';
import { onRequestGet as refGet } from '../functions/api/ref.js';

const TW = [{ is_grok: 0, text: 'Vaccines cause autism, everyone knows it.' }, { is_grok: 1, text: 'Large studies of millions of kids found no link. Correlation is not causation.' }];
const OUT = { verdict: 'grok', confidence: 'high', score_grok: 9, score_human: 2, summary: 'Grok cited evidence; the human did not.', grok_best: 'Large studies found no link', human_best: 'none',
  fallacies: [{ side: 'human', name: 'appeal to popularity', quote: 'everyone knows it' }, { side: 'grok', name: 'straw man', quote: 'a quote that is not in the thread' }] };

test('parseRef reads object, JSON string and choices shapes; drops quotes not in the thread', () => {
  for (const r of [{ response: OUT }, { response: 'Sure: ' + JSON.stringify(OUT) }, { choices: [{ message: { content: JSON.stringify(OUT) } }] }]) {
    const p = parseRef(r, TW);
    assert.equal(p.verdict, 'grok'); assert.equal(p.score_grok, 9);
    assert.deepEqual(p.fallacies, [{ side: 'human', name: 'appeal to popularity', quote: 'everyone knows it' }]);
  }
  assert.equal(parseRef({ response: { ...OUT, verdict: 'grok wins' } }, TW), null);
  assert.equal(parseRef({ response: 'no json here' }, TW), null);
  assert.equal(parseRef({ response: { ...OUT, summary: '' } }, TW), null);
});

test('referee uses Llama 4 Scout with a JSON schema, and needs both sides', async () => {
  let call; const env = { AI: { run: async (m, o) => (call = { m, o }, { response: OUT }) } };
  assert.equal((await referee(env, TW)).verdict, 'grok');
  assert.equal(call.m, REF_MODEL); assert.match(REF_MODEL, /llama-4-scout/);
  assert.equal(call.o.response_format.type, 'json_schema');
  assert.equal(await referee(env, [TW[0]]), null);
  assert.equal(await referee({ AI: { run: async () => { throw new Error('down'); } } }, TW), null);
});

const T = Math.floor(Date.now() / 1000) - 3600;
function env(ai = async () => ({ response: OUT })) {
  const DB = testD1();
  DB.db.exec(`INSERT INTO posts (id, grok_tweet_id, status, fetched_at, approved_at) VALUES (1,'g1','approved',${T},${T}), (2,'g2','pending',${T},NULL), (3,'g3','approved',${T},${T});
    INSERT INTO post_tweets (post_id, pos, tweet_id, author_handle, is_grok, text) VALUES (1,0,'a','h',0,'${TW[0].text}'),(1,1,'b','grok',1,'${TW[1].text}'),(2,0,'c','h',0,'${TW[0].text}'),(2,1,'d','grok',1,'${TW[1].text}');`);
  return { DB, AI: { run: ai }, REF_PER_DAY: '20' };
}

test('runRefs: approved first, daily cap, failures are not retried every step', async () => {
  const e = env();
  assert.deepEqual(await runRefs(e, 1), { ran: 1, failed: 0 });
  assert.equal(e.DB.db.prepare('SELECT post_id FROM post_ref').get().post_id, 1);
  await runRefs(e, 5);
  assert.equal(e.DB.db.prepare('SELECT COUNT(*) n FROM post_ref').get().n, 2, 'post 3 has no tweets');
  const capped = env(); capped.REF_PER_DAY = '1'; await runRefs(capped, 5);
  assert.equal(capped.DB.db.prepare('SELECT COUNT(*) n FROM post_ref').get().n, 1);
  const bad = env(async () => ({ response: 'nope' }));
  assert.deepEqual(await runRefs(bad, 1), { ran: 0, failed: 1 });
  assert.deepEqual(await runRefs(bad, 1), { ran: 0, failed: 1 });   // the next post, not post 1 again
  assert.deepEqual(await runRefs(bad, 1), { ran: 0, failed: 0 });
});

test('/api/ref shows a verdict only after this viewer voted, never a hidden one', async () => {
  const e = env(); await runRefs(e, 5);
  const get = cookie => refGet({ env: e, request: new Request('https://grokvshumans.com/api/ref?ids=1,2', { headers: cookie ? { Cookie: cookie } : {} }) }).then(r => r.json());
  assert.deepEqual((await get()).refs, {});
  const v = await guestVote(e, new Request('https://grokvshumans.com/api/vote', { headers: { 'CF-Connecting-IP': '9.9.9.9' } }), { type: 'post', id: '1', choice: 'human' });
  const cookie = v.headers.get('Set-Cookie').split(';')[0];
  const d = await get(cookie);
  assert.deepEqual(Object.keys(d.refs), ['1']); assert.equal(d.refs[1].verdict, 'grok'); assert.equal(d.refs[1].shown, undefined);
  e.DB.db.exec('UPDATE post_ref SET shown = 0 WHERE post_id = 1');
  assert.deepEqual((await get(cookie)).refs, {});
});

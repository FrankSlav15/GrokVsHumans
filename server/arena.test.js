import test from 'node:test';
import assert from 'node:assert/strict';
import { testD1 } from './test-d1.js';
import { nextArenaStart, arenaState, arenaIcs, liveArenaPost } from './arena.js';
import { guestVote } from './guest.js';
import { onRequestGet as feedGet } from '../functions/api/feed.js';

const chi = s => new Date(s * 1000).toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'short', hour: 'numeric', hourCycle: 'h23' });

test('next slot is Friday 7 PM Chicago, across DST changes', () => {
  for (const d of ['2026-12-03T12:00:00Z', '2026-03-06T12:00:00Z', '2026-03-09T12:00:00Z', '2026-10-30T12:00:00Z', '2026-11-02T12:00:00Z']) {
    const s = nextArenaStart(Date.parse(d) / 1000);
    assert.equal(chi(s).replace(',', ''), 'Fri 19', d); assert.ok(s > Date.parse(d) / 1000);
    assert.ok(s - Date.parse(d) / 1000 <= 7 * 86400);
  }
  const fri8pm = Date.parse('2026-12-05T02:00:00Z') / 1000;   // Fri Dec 4, 8 PM CST: this week's slot has passed
  assert.equal(new Date(nextArenaStart(fri8pm) * 1000).toISOString(), '2026-12-12T01:00:00.000Z');
});

test('ics file is valid and escapes text', () => {
  const s = arenaIcs({ id: 7, post_id: '12', headline: 'Grok vs. @a: Is math, invented; or found?', starts_at: 1796000000, ends_at: 1796172800 }, 1795000000);
  assert.match(s, /^BEGIN:VCALENDAR\r\n/); assert.match(s, /END:VCALENDAR\r\n$/);
  assert.match(s, /DTSTART:20261130T\d{6}Z/); assert.match(s, /UID:arena-7@grokvshumans.com/);
  assert.match(s, /invented\\; or found\?/); assert.ok(s.split('\r\n').every(l => l.length <= 75));
});

const T = Math.floor(Date.now() / 1000);
function env() {
  const DB = testD1();
  DB.db.exec(`INSERT INTO posts (id, grok_tweet_id, status, fetched_at, approved_at, headline) VALUES (1,'g1','approved',${T - 9e5},${T - 9e5},'Old'), (2,'g2','pending',${T},NULL,'Arena'), (3,'g3','approved',${T - 9e5},${T - 9e5},'Last week');
    INSERT INTO post_tweets (post_id, pos, tweet_id, author_handle, is_grok, text) VALUES (2,0,'a','h',0,'hi'),(2,1,'b','grok',1,'yo');
    INSERT INTO users (x_id, handle, created_at, last_login) VALUES ('5','u',${T},${T});
    INSERT INTO votes (item_type, item_id, x_id, choice, created_at, updated_at) VALUES ('post','2','5','grok',${T},${T}), ('post','3','5','human',${T},${T});
    INSERT INTO arena_events (post_id, starts_at, ends_at, created_at) VALUES (2, ${T - 60}, ${T + 3600}, ${T}), (3, ${T - 3 * 86400}, ${T - 86400}, ${T}), (1, ${T + 5 * 86400}, ${T + 7 * 86400}, ${T});`);
  return { DB };
}

test('arena state: a live night publishes its pending post; last night shows the result; next is listed', async () => {
  const e = env(), s = await arenaState(e, T);
  assert.equal(s.live.post_id, '2'); assert.equal(s.next.post_id, '1');
  assert.deepEqual(s.last.votes, { grok: 0, human: 1 }); assert.equal(s.last.winner, 'human');
  assert.deepEqual({ ...e.DB.db.prepare('SELECT status, approved_at FROM posts WHERE id = 2').get() }, { status: 'approved', approved_at: T - 60 });
});

test('while live: feed and guest-vote responses hide the tallies', async () => {
  const e = env();
  const d = await (await feedGet({ request: new Request('https://grokvshumans.com/api/feed?view=new'), env: e, waitUntil() {} })).json();
  const p = d.posts.find(x => x.id === '2');
  assert.ok(p, 'published at start'); assert.deepEqual(p.votes, { grok: 0, human: 0 }); assert.equal(p.arena.live, true);
  assert.deepEqual(d.posts.find(x => x.id === '3').votes, { grok: 0, human: 1 });
  const r = await (await guestVote(e, new Request('https://grokvshumans.com/api/vote', { headers: { 'CF-Connecting-IP': '3.3.3.3' } }), { type: 'post', id: '2', choice: 'human' })).json();
  assert.deepEqual(r.guest_votes, { grok: 0, human: 0 }); assert.equal(r.arena, true);
  assert.equal(e.DB.db.prepare('SELECT COUNT(*) n FROM guest_votes').get().n, 1, 'the vote itself counts');
  assert.equal(await liveArenaPost(e, T + 7200), null);
});

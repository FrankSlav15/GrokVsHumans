// GET /api/scoreboard -> all-time Grok vs. Humans wins (X-verified votes only) and the Thread of the Day.
// Public and the same for everyone: edge-cached for 5 minutes.
import { json, now } from '../../server/lib.js';
import { tally, pickTotd, chicagoDay } from '../../server/scoreboard.js';
import { liveArenaPost } from '../../server/arena.js';

const TTL = 300;
export async function onRequestGet(ctx) {
  const { request, env } = ctx;
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(new URL(request.url).origin + '/api/scoreboard', { method: 'GET' });
  if (cache) { const hit = await cache.match(key); if (hit) return hit; }
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.headline, p.approved_at,
       (SELECT SUM(choice='grok') FROM votes v WHERE v.item_type='post' AND v.item_id = CAST(p.id AS TEXT)) g,
       (SELECT SUM(choice='human') FROM votes v WHERE v.item_type='post' AND v.item_id = CAST(p.id AS TEXT)) h,
       (SELECT SUM(value=1) FROM reactions r WHERE r.target_type='post' AND r.target_id = CAST(p.id AS TEXT)) l,
       (SELECT COUNT(*) FROM comments m WHERE m.item_type='post' AND m.item_id = CAST(p.id AS TEXT) AND m.status='visible') n
     FROM posts p WHERE p.status = 'approved' AND p.approved_at <= ?1 ORDER BY p.approved_at DESC LIMIT 5000`
  ).bind(now()).all();
  const live = await liveArenaPost(env);
  if (live) results.splice(0, results.length, ...results.filter(r => String(r.id) !== live.id));   // counted when its night ends
  const day = chicagoDay(), recent = results.filter(r => r.approved_at > now() - 60 * 86400);
  const t = pickTotd(recent.length ? recent : results, day);
  const res = json({ score: tally(results), totd: t ? { id: String(t.id), headline: t.headline } : null, day }, 200,
    { 'Cache-Control': `public, max-age=60, s-maxage=${TTL}` });
  if (cache) ctx.waitUntil?.(cache.put(key, res.clone()));
  return res;
}

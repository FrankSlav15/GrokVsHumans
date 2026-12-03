// GET /api/ref?ids=1,2,3 -> {refs: {id: ref}} for the posts THIS viewer has already voted on (signed-in votes, or this
// browser's guest votes). The AI Ref never shows before your own vote, so it cannot steer it. Hidden calls never show.
import { json, getSessionUser, sha256hex } from '../../server/lib.js';
import { guestToken } from '../../server/guest.js';
import { rowRef } from '../../server/ref.js';
import { hasTable } from '../../server/schema.js';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
export async function onRequestGet({ request, env }) {
  const ids = [...new Set((new URL(request.url).searchParams.get('ids') || '').split(',').filter(s => /^[0-9]{1,9}$/.test(s)))].slice(0, 40);
  if (!ids.length || !(await hasTable(env, 'post_ref'))) return json({ refs: {} }, 200, NO_STORE);
  const user = await getSessionUser(env, request);
  const ph = ids.map((_, i) => `?${i + 2}`).join(',');
  let voted;
  if (user) voted = env.DB.prepare(`SELECT item_id FROM votes WHERE item_type = 'post' AND x_id = ?1 AND item_id IN (${ph})`).bind(String(user.x_id), ...ids);
  else {
    const tok = guestToken(request);
    if (!tok || !(await hasTable(env, 'guest_votes'))) return json({ refs: {} }, 200, NO_STORE);
    voted = env.DB.prepare(`SELECT item_id FROM guest_votes WHERE voter = ?1 AND item_id IN (${ph})`).bind(await sha256hex(tok), ...ids);
  }
  const mine = (await voted.all()).results.map(r => Number(r.item_id));
  if (!mine.length) return json({ refs: {} }, 200, NO_STORE);
  const { results } = await env.DB.prepare(`SELECT * FROM post_ref WHERE shown = 1 AND post_id IN (${mine.map((_, i) => `?${i + 1}`).join(',')})`).bind(...mine).all();
  const refs = {}; for (const r of results) { const o = rowRef(r); delete o.shown; refs[o.post_id] = o; }
  return json({ refs }, 200, NO_STORE);
}

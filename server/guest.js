// Guest votes: vote without signing in, then "Sign in with X to make it count" (migration 0020).
// Guest tallies are shown separately and never rank anything; see migrations-v2/0020_guest_votes.sql.
import { json, now, sha256hex, getCookie, setCookie, randomToken, clientIp, rateLimit, rateLimited, itemExists, MIN_AGE_WRITE } from './lib.js';
import { hasTable } from './schema.js';
import { liveArenaPost } from './arena.js';

export const GUEST_COOKIE = '__Host-gvh_guest';
export const GUEST_TTL = 60 * 60 * 24 * 365;
export const GUEST_LIMIT = { max: 60, win: 3600 };   // per browser per hour; per IP it is 3x this
const day = () => new Date().toISOString().slice(0, 10);

// {id, choice} for a valid guest vote body (posts only; choice null/'' removes the vote), else null.
export function parseGuestVote(body) {
  const id = String(body?.id ?? ''), choice = body?.choice ?? null;
  if (body?.type !== 'post' || !/^[0-9]{1,9}$/.test(id)) return null;
  if (!['grok', 'human', null, ''].includes(choice)) return null;
  return { id, choice: choice || null };
}
export const guestToken = request => { const t = getCookie(request, GUEST_COOKIE); return t && /^[A-Za-z0-9_-]{20,100}$/.test(t) ? t : null; };

export async function guestTotals(env, id) {
  const r = await env.DB.prepare("SELECT SUM(choice='grok') g, SUM(choice='human') h FROM guest_votes WHERE item_id = ?1").bind(id).first();
  return { grok: r?.g || 0, human: r?.h || 0 };
}

// POST /api/vote without a session.
export async function guestVote(env, request, body) {
  const v = parseGuestVote(body);
  if (!v) return json({ error: 'sign_in_required' }, 401);   // old battles, projects: sign-in only, as before
  if (!(await hasTable(env, 'guest_votes'))) return json({ error: 'sign_in_required' }, 401);
  if (!(await itemExists(env, request, 'post', v.id))) return json({ error: 'unknown_item' }, 404);
  let tok = guestToken(request); const headers = {};
  if (!tok) { tok = randomToken(24); headers['Set-Cookie'] = setCookie(GUEST_COOKIE, tok, GUEST_TTL); }
  const [voter, ipHash] = await Promise.all([sha256hex(tok), sha256hex(clientIp(request) + '|' + day())]);
  if (!(await rateLimit(env, 'gvote:b:' + voter, GUEST_LIMIT))) return rateLimited(GUEST_LIMIT.win);
  if (!(await rateLimit(env, 'gvote:ip:' + ipHash, { max: GUEST_LIMIT.max * 3, win: GUEST_LIMIT.win }))) return rateLimited(GUEST_LIMIT.win);
  const t = now();
  if (!v.choice) await env.DB.prepare('DELETE FROM guest_votes WHERE item_id = ?1 AND voter = ?2').bind(v.id, voter).run();
  else await env.DB.prepare(
    `INSERT INTO guest_votes (item_id, voter, choice, ip_hash, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)
     ON CONFLICT(item_id, voter) DO UPDATE SET choice = excluded.choice, ip_hash = excluded.ip_hash, updated_at = excluded.updated_at`
  ).bind(v.id, voter, v.choice, ipHash, t).run();
  const hidden = (await liveArenaPost(env))?.id === v.id;   // Arena Night: tallies hidden until it ends
  return json({ ok: true, guest: true, id: v.id, mine: v.choice, guest_votes: hidden ? { grok: 0, human: 0 } : await guestTotals(env, v.id), ...(hidden ? { arena: true } : {}) }, 200, headers);
}

// Sign-in: move this browser's guest votes to the account. A vote the account already has wins.
// Accounts younger than MIN_AGE_WRITE cannot vote yet, so their guest votes stay guest votes.
export function canMerge(xCreatedAt, t = now()) { return !!xCreatedAt && t - xCreatedAt >= MIN_AGE_WRITE; }
export async function mergeGuestStmts(env, token, xId) {
  const voter = await sha256hex(token);
  return [
    env.DB.prepare(`INSERT OR IGNORE INTO votes (item_type, item_id, x_id, choice, created_at, updated_at)
      SELECT 'post', g.item_id, ?1, g.choice, g.created_at, g.updated_at FROM guest_votes g
       WHERE g.voter = ?2 AND EXISTS (SELECT 1 FROM posts p WHERE p.id = CAST(g.item_id AS INTEGER) AND p.status = 'approved')`).bind(String(xId), voter),
    env.DB.prepare('DELETE FROM guest_votes WHERE voter = ?1').bind(voter),
  ];
}

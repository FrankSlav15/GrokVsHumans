// POST /api/admin/arena   (admins only)
//   {action:'schedule', id, starts_at?}  -> make post `id` (pending or approved, not part of a branch thread) an Arena
//                                           Night. starts_at defaults to the next weekly slot (Fri 7 PM Chicago).
//   {action:'cancel', event_id}          -> cancel a scheduled night (a pending post that was published at start stays published).
// Nothing is posted to X.
import { json, readJsonPost, requireAdmin, now } from '../../../server/lib.js';
import { hasTable } from '../../../server/schema.js';
import { hasBranchSchema } from '../../../server/branchdb.js';
import { slot, arenaHours } from '../../../server/arena.js';

export async function onRequestPost({ request, env }) {
  const [body, bad] = await readJsonPost(request);
  if (bad) return bad;
  const [admin, denied] = await requireAdmin(env, request);
  if (denied) return denied;
  if (!(await hasTable(env, 'arena_events'))) return json({ error: 'migration_0022_not_applied' }, 409);
  const t = now();
  if (body?.action === 'cancel') {
    const r = await env.DB.prepare("UPDATE arena_events SET status = 'cancelled' WHERE id = ?1 AND status = 'scheduled' AND ends_at > ?2").bind(Number(body.event_id), t).run();
    return r.meta?.changes ? json({ ok: true }) : json({ error: 'not_found' }, 404);
  }
  if (body?.action !== 'schedule') return json({ error: 'bad_request' }, 400);
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return json({ error: 'bad_request' }, 400);
  const p = await env.DB.prepare(`SELECT id, status${(await hasBranchSchema(env)) ? ', thread_id' : ', NULL thread_id'} FROM posts WHERE id = ?1`).bind(id).first();
  if (!p || !['pending', 'approved'].includes(p.status)) return json({ error: 'not_found' }, 404);
  if (p.thread_id) return json({ error: 'branch_thread', message: 'Pick a single-thread post' }, 422);
  let starts = body.starts_at == null ? null : Number(body.starts_at);
  if (starts == null) {   // next free weekly slot
    const last = await env.DB.prepare("SELECT MAX(ends_at) e FROM arena_events WHERE status = 'scheduled'").first();
    starts = slot(env, Math.max(t, (last?.e || 0) - 1));
  }
  if (!Number.isInteger(starts) || starts < t - 60 || starts > t + 60 * 86400) return json({ error: 'bad_time' }, 400);
  const ends = starts + arenaHours(env) * 3600;
  const clash = await env.DB.prepare("SELECT id FROM arena_events WHERE status = 'scheduled' AND starts_at < ?2 AND ends_at > ?1").bind(starts, ends).first();
  if (clash) return json({ error: 'overlaps', event_id: clash.id }, 409);
  const r = await env.DB.prepare('INSERT INTO arena_events (post_id, starts_at, ends_at, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5) RETURNING id')
    .bind(id, starts, ends, String(admin.x_id), t).first();
  return json({ ok: true, event: { id: r.id, post_id: String(id), starts_at: starts, ends_at: ends, post_status: p.status } });
}

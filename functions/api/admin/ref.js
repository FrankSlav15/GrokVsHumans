// POST /api/admin/ref {id, action: run | hide | show}   (admins only)
// run: judge the post now (Workers AI) and store/replace its AI Ref; hide/show: pull a bad call from the public feed or put it back.
import { json, readJsonPost, requireAdmin } from '../../../server/lib.js';
import { refPost, rowRef } from '../../../server/ref.js';
import { hasTable } from '../../../server/schema.js';

export async function onRequestPost({ request, env }) {
  const [body, bad] = await readJsonPost(request);
  if (bad) return bad;
  const [, denied] = await requireAdmin(env, request);
  if (denied) return denied;
  const id = Number(body?.id), action = String(body?.action || '');
  if (!Number.isInteger(id) || id <= 0 || !['run', 'hide', 'show'].includes(action)) return json({ error: 'bad_request' }, 400);
  if (!(await hasTable(env, 'post_ref'))) return json({ error: 'migration_0021_not_applied' }, 409);
  if (action === 'run') {
    const r = await refPost(env, id);
    if (!r.ok) return json({ error: r.error }, 422);
    await env.DB.prepare('DELETE FROM kv WHERE k = ?1').bind('ref_fail:' + id).run();
  } else {
    const r = await env.DB.prepare('UPDATE post_ref SET shown = ?1 WHERE post_id = ?2').bind(action === 'show' ? 1 : 0, id).run();
    if (!r.meta?.changes) return json({ error: 'no_ref' }, 404);
  }
  return json({ ok: true, ref: rowRef(await env.DB.prepare('SELECT * FROM post_ref WHERE post_id = ?1').bind(id).first()) });
}

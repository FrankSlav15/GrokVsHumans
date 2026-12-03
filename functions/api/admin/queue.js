// GET /api/admin/queue?status=pending|approved|skipped|blocked|hidden  (admins only)
import { json, requireAdmin, isAdmin } from '../../../server/lib.js';
// ',id1,id2,' for SQL instr(): posts added by an admin (quick-add) are source 'manual' + suggested_by_x_id = admin
const ADM = env => ',' + String(env.ADMIN_X_IDS || '').split(',').map(x => x.trim()).filter(Boolean).join(',') + ',';
const byAdmin = (env, p) => p.source === 'manual' && !!p.suggested_by_x_id && isAdmin(env, p.suggested_by_x_id);
import { TOPICS, headlineMismatch } from '../../../server/v2.js';
import { rebuildConfig } from '../../../server/config.js';
import { hasBranchSchema } from '../../../server/branchdb.js';
import { hasTable } from '../../../server/schema.js';
import { rowRef } from '../../../server/ref.js';

// AI Ref verdicts (migration 0021) by post id; admins always see them, hidden ones included (ref.shown says which).
async function refsFor(env, ids) {
  const R = {};
  if (!ids.length || !(await hasTable(env, 'post_ref'))) return R;
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const { results } = await env.DB.prepare(`SELECT * FROM post_ref WHERE post_id IN (${chunk.map((_, j) => `?${j + 1}`).join(',')})`).bind(...chunk).all();
    for (const r of results) R[r.post_id] = rowRef(r);
  }
  return R;
}
// Scheduled or live Arena Nights (migration 0022) by post id.
async function arenaFor(env) {
  const A = {};
  if (!(await hasTable(env, 'arena_events'))) return A;
  const { results } = await env.DB.prepare("SELECT id, post_id, starts_at, ends_at FROM arena_events WHERE status = 'scheduled' AND ends_at > strftime('%s','now') ORDER BY starts_at").all();
  for (const r of results) A[r.post_id] = { event_id: r.id, starts_at: r.starts_at, ends_at: r.ends_at };
  return A;
}

export async function onRequestGet({ request, env }) {
  const [, denied] = await requireAdmin(env, request);
  if (denied) return denied;
  const q = new URL(request.url).searchParams;
  const status = ['pending', 'approved', 'skipped', 'blocked', 'hidden'].includes(q.get('status')) ? q.get('status') : 'pending';
  if (q.get('view') === 'batch') return batchView(env);
  if (q.get('id')) return onePost(env, Number(q.get('id')));
  const [posts, tweets, topics, counts, spend, blocked] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM posts WHERE status = ?1 ORDER BY ${status === 'pending' ? "(source = 'manual' AND instr(?2, ',' || suggested_by_x_id || ',') > 0) DESC, CASE WHEN source = 'manual' AND instr(?2, ',' || suggested_by_x_id || ',') > 0 THEN -fetched_at END, low_priority, x_engagement DESC, id" : 'COALESCE(approved_at, fetched_at) DESC'} LIMIT 100`).bind(...(status === 'pending' ? [status, ADM(env)] : [status])),
    env.DB.prepare(`SELECT t.* FROM post_tweets t JOIN posts p ON p.id = t.post_id WHERE p.status = ?1 ORDER BY t.post_id, t.pos`).bind(status),
    env.DB.prepare(`SELECT pt.* FROM post_topics pt JOIN posts p ON p.id = pt.post_id WHERE p.status = ?1`).bind(status),
    env.DB.prepare(`SELECT status, COUNT(*) n FROM posts GROUP BY status`),
    env.DB.prepare(`SELECT SUM(CASE WHEN day = strftime('%Y-%m-%d','now') THEN est_cost END) today, SUM(CASE WHEN month = strftime('%Y-%m','now') THEN est_cost END) month, MAX(at) last_run FROM fetch_log`),
    env.DB.prepare(`SELECT handle, reason, created_at FROM blocked_authors ORDER BY created_at DESC LIMIT 200`),
  ]);
  const caps = await env.DB.prepare("SELECT v FROM kv WHERE k = 'caps'").first().then(r => JSON.parse(r?.v || 'null')).catch(() => null) || { day: 1.5, month: 45 };
  const W = {}; for (const t of tweets.results) (W[t.post_id] ||= []).push({ ...t, media: JSON.parse(t.media_json || '[]'), media_json: undefined });
  const T = {}; for (const t of topics.results) (T[t.post_id] ||= []).push({ topic: t.topic, suggested: !!t.suggested });
  const [R, A] = await Promise.all([refsFor(env, posts.results.map(p => p.id)), arenaFor(env)]);
  return json({
    status, topics: TOPICS,
    counts: Object.fromEntries(counts.results.map(r => [r.status, r.n])),
    spend: { today: spend.results[0]?.today || 0, month: spend.results[0]?.month || 0, last_run: spend.results[0]?.last_run || null, caps },
    blocked: blocked.results,
    // mid_thread: same free check the approve action uses (first stored post is not the conversation root)
    posts: posts.results.map(p => ({ ...p, added_by_admin: byAdmin(env, p), title_mismatch: headlineMismatch(p.headline, p.human_handle), tweets: W[p.id] || [], topics: T[p.id] || [], ref: R[p.id] || null, arena: A[p.id] || null, mid_thread: !!p.conversation_id && (W[p.id]?.[0]?.tweet_id || null) !== p.conversation_id })),
    rejects: await recentRejects(env),
  });
}

async function recentRejects(env) {
  if (!(await hasBranchSchema(env))) return [];
  const since = Math.floor(Date.now() / 1000) - 14 * 86400;
  const { results } = await env.DB.prepare(
    `SELECT r.thread_id, r.title, r.reason, r.score, r.handles, t.headline AS thread_headline, t.root_tweet_id
       FROM branch_rejects r JOIN threads t ON t.id = r.thread_id
      WHERE r.created_at > ?1 ORDER BY r.id DESC LIMIT 40`
  ).bind(since).all();
  return results;
}

// ?id=N: one post in the live feed's shape (tweets as /api/feed returns them) for the batch-view preview modal.
async function onePost(env, id) {
  if (!Number.isInteger(id) || id <= 0) return json({ error: 'bad_request' }, 400);
  const [posts, tweets, topics] = await env.DB.batch([
    env.DB.prepare("SELECT id, status, headline, COALESCE(tweet_created_at, fetched_at) AS created_at, 'https://x.com/grok/status/' || grok_tweet_id AS url, human_handle, grok_tweet_id, conversation_id, review_score, review_reason, review_batch, review_title, rebuild_state, rebuild_note, x_engagement FROM posts WHERE id = ?1").bind(id),
    env.DB.prepare('SELECT * FROM post_tweets WHERE post_id = ?1 ORDER BY pos').bind(id),
    env.DB.prepare('SELECT topic FROM post_topics WHERE post_id = ?1').bind(id),
  ]);
  const p = posts.results[0];
  if (!p) return json({ error: 'not_found' }, 404);
  const tw = tweets.results.map(r => ({ id: r.tweet_id, pos: r.pos, handle: r.author_handle, name: r.author_name, avatar: r.author_avatar, verified: !!r.verified,
    grok: !!r.is_grok, text: r.text, media: JSON.parse(r.media_json || '[]'), created_at: r.created_at }));
  const ref = (await refsFor(env, [id]))[id] || null;
  return json({ topics: TOPICS, post: { ...p, tweets: tw, ref, topics: topics.results.map(r => r.topic).sort((a, b) => TOPICS.indexOf(a) - TOPICS.indexOf(b)),
    mid_thread: !!p.conversation_id && (tw[0]?.id || null) !== p.conversation_id } });
}

// ?view=batch: every pending post as a compact card (no chain text) grouped by review batch, with rebuild-cost inputs.
async function batchView(env) {
  const extra = (await hasBranchSchema(env)) ? ', p.battle_score, p.battle_borderline, p.battle_flags, p.thread_id, p.battle_reason' : '';
  const [posts, topics, spend] = await env.DB.batch([
    env.DB.prepare(`SELECT p.id, p.headline, p.human_handle, p.source, p.suggested_by_x_id, p.x_engagement, p.grok_tweet_id, p.review_score, p.review_reason, p.review_batch, p.review_title, p.rebuild_state, p.rebuild_note, p.low_priority${extra},
      (SELECT COUNT(*) FROM post_tweets t WHERE t.post_id = p.id) n_tweets,
      (SELECT tweet_id FROM post_tweets t WHERE t.post_id = p.id ORDER BY t.pos DESC LIMIT 1) last_tweet_id,
      (p.conversation_id IS NOT NULL AND COALESCE((SELECT tweet_id FROM post_tweets t WHERE t.post_id = p.id AND t.pos = 0), '') != p.conversation_id) mid_thread
      FROM posts p WHERE p.status = 'pending' ORDER BY (p.source = 'manual' AND instr(?1, ',' || p.suggested_by_x_id || ',') > 0) DESC, CASE WHEN p.source = 'manual' AND instr(?1, ',' || p.suggested_by_x_id || ',') > 0 THEN -p.fetched_at END, COALESCE(p.review_score, 0) DESC, p.x_engagement DESC, p.id`).bind(ADM(env)),
    env.DB.prepare(`SELECT pt.post_id, pt.topic FROM post_topics pt JOIN posts p ON p.id = pt.post_id WHERE p.status = 'pending'`),
    env.DB.prepare(`SELECT SUM(CASE WHEN day = strftime('%Y-%m-%d','now') THEN est_cost END) today, SUM(CASE WHEN month = strftime('%Y-%m','now') THEN est_cost END) month FROM fetch_log`),
  ]);
  const caps = await env.DB.prepare("SELECT v FROM kv WHERE k = 'caps'").first().then(r => JSON.parse(r?.v || 'null')).catch(() => null) || { day: 1.5, month: 45 };
  const T = {}; for (const t of topics.results) (T[t.post_id] ||= []).push(t.topic);
  const R = await refsFor(env, posts.results.map(p => p.id));
  return json({
    view: 'batch', rebuild_max_usd: rebuildConfig(env).maxUsd,
    spend: { today: spend.results[0]?.today || 0, month: spend.results[0]?.month || 0, caps },
    posts: posts.results.map(p => ({ ...p, added_by_admin: byAdmin(env, p), mid_thread: !!p.mid_thread, topics: T[p.id] || [], ref: R[p.id] || null, title_mismatch: headlineMismatch(p.headline, p.human_handle) || headlineMismatch(p.review_title, p.human_handle) })),
  });
}

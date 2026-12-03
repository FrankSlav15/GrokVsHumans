// GET /p/:id  – crawlable share page for one approved post: real title/description/card for X, iMessage,
// Google. People are sent straight on to /#p:id (the normal feed); crawlers and link previews read this page.
import { sharePage } from '../../server/seo.js';
import { liveArenaPost } from '../../server/arena.js';

export async function onRequestGet({ params, env, request, waitUntil }) {
  const id = String(params.id || '');
  if (!/^[0-9]{1,9}$/.test(id)) return Response.redirect(new URL('/', request.url).toString(), 302);
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(new URL(request.url).origin + '/p/' + id);
  if (cache) { const hit = await cache.match(key); if (hit) return hit; }
  const post = await env.DB.prepare("SELECT id, headline, human_handle FROM posts WHERE id = ?1 AND status = 'approved'").bind(id).first();
  if (!post) return Response.redirect(new URL('/', request.url).toString(), 302);
  const [{ results: tweets }, votes] = await Promise.all([
    env.DB.prepare('SELECT author_handle, is_grok, text FROM post_tweets WHERE post_id = ?1 ORDER BY pos LIMIT 12').bind(id).all(),
    env.DB.prepare("SELECT SUM(choice='grok') grok, SUM(choice='human') human FROM votes WHERE item_type='post' AND item_id = ?1").bind(id).first(),
  ]);
  const hide = (await liveArenaPost(env))?.id === id;   // Arena Night: no running tally in link previews
  const res = new Response(sharePage(post, tweets, hide ? {} : votes || {}), { headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=0, s-maxage=600' } });
  if (cache) waitUntil?.(cache.put(key, res.clone()));
  return res;
}

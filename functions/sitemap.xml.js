// GET /sitemap.xml – home, about, projects and every approved post's share page.
import { sitemapXml } from '../server/seo.js';

export async function onRequestGet({ env }) {
  const { results } = await env.DB.prepare("SELECT id, approved_at FROM posts WHERE status = 'approved' ORDER BY approved_at DESC LIMIT 5000").all();
  return new Response(sitemapXml(results), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}

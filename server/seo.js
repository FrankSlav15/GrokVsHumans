// Share pages and sitemap helpers (Phase 0 of the Dec 2026 build plan).
// Pure functions so they can be unit-tested without D1.
export const SITE = 'https://grokvshumans.com';
export const OG_DEFAULT = SITE + '/assets/og/default.png';
const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|quora link|whatsapp|telegram|discord|slack|skype|vkshare|pinterest|redditbot|applebot|bingpreview|x\.com|twitter/i;

export const isBot = ua => BOT_UA.test(String(ua || ''));
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };

// post: { id, headline, human_handle }, tweets: [{ author_handle, is_grok, text }], votes: { grok, human }
export function sharePage(post, tweets, votes = { grok: 0, human: 0 }) {
  const id = String(post.id);
  const title = clip(post.headline || `Grok vs. @${post.human_handle || 'a human'}`, 90);
  const first = tweets.find(t => !t.is_grok) || tweets[0] || { text: '' };
  const g = Number(votes.grok || 0), h = Number(votes.human || 0);
  const tally = g + h ? ` Votes so far: Grok ${g}, Humans ${h}.` : '';
  const desc = clip(`"${clip(first.text, 140)}" — who won the argument? Read the thread and vote.${tally}`, 200);
  const url = `${SITE}/p/${id}`;
  const body = tweets.map(t => `<li class="${t.is_grok ? 'g' : 'h'}"><b>@${esc(t.author_handle)}</b><p>${esc(t.text)}</p></li>`).join('');
  return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} – Grok vs. Humans</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article"><meta property="og:site_name" content="Grok vs. Humans">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}"><meta property="og:image" content="${OG_DEFAULT}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${OG_DEFAULT}">
<link rel="stylesheet" href="/assets/v2/feed.css">
<style>.sp{max-width:640px;margin:0 auto;padding:1rem}.sp ol{list-style:none;padding:0}.sp li{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:.7rem .9rem;margin:.6rem 0}.sp li.g b{color:var(--grok-l)}.sp li.h b{color:var(--human-l)}.sp p{margin:.3rem 0 0;white-space:pre-wrap}.sp .go{display:block;text-align:center;padding:.9rem;border-radius:12px;background:var(--grad);color:#09090b;font-weight:700;text-decoration:none}</style>
</head><body><main class="sp">
<h1>${esc(title)}</h1>
<a class="go" href="/#p${esc(id)}">Who won? Vote in the arena</a>
<ol>${body}</ol>
<a class="go" href="/#p${esc(id)}">Vote: Grok or the human?</a>
</main>
<script>if(!${BOT_UA}.test(navigator.userAgent))location.replace('/#p${esc(id)}');</script>
</body></html>`;
}

export function sitemapXml(rows, staticPaths = ['/', '/about', '/projects']) {
  const day = s => new Date(Number(s) * 1000).toISOString().slice(0, 10);
  const urls = staticPaths.map(p => `<url><loc>${SITE}${p}</loc></url>`)
    .concat(rows.map(r => `<url><loc>${SITE}/p/${Number(r.id)}</loc>${r.approved_at ? `<lastmod>${day(r.approved_at)}</lastmod>` : ''}</url>`));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>\n`;
}

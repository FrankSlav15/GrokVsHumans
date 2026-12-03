import test from 'node:test';
import assert from 'node:assert/strict';
import { sharePage, sitemapXml, isBot } from './seo.js';

test('share page has card tags, escapes text, links to the feed', () => {
  const html = sharePage({ id: 315, headline: 'Grok vs. @a: <b>signs</b>' }, [{ author_handle: 'a', is_grok: 0, text: 'Are "signs" universal?' }, { author_handle: 'grok', is_grok: 1, text: 'Mostly.' }], { grok: 2, human: 1 });
  assert.match(html, /twitter:card" content="summary_large_image"/);
  assert.match(html, /<link rel="canonical" href="https:\/\/grokvshumans.com\/p\/315">/);
  assert.ok(!html.includes('<b>signs</b>'));
  assert.match(html, /Votes so far: Grok 2, Humans 1/);
  assert.match(html, /href="\/#p315"/);
});
test('sitemap lists static pages and posts', () => {
  const x = sitemapXml([{ id: 7, approved_at: 1793720821 }]);
  assert.match(x, /<loc>https:\/\/grokvshumans.com\/<\/loc>/);
  assert.match(x, /<loc>https:\/\/grokvshumans.com\/p\/7<\/loc><lastmod>2026-/);
});
test('bot detection', () => {
  assert.ok(isBot('Twitterbot/1.0'));
  assert.ok(isBot('Mozilla/5.0 (compatible; Googlebot/2.1)'));
  assert.ok(!isBot('Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 Version/26.1 Mobile/15E148 Safari/604.1'));
});

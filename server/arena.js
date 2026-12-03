// Arena Night (Phase 3): a weekly 48-hour site-wide vote on one thread, on the site only (nothing is posted to X).
// Default slot: Friday 7:00 PM America/Chicago to Sunday 7:00 PM (ARENA_DOW / ARENA_HOUR / ARENA_HOURS override).
import { hasTable } from './schema.js';

export const SITE = 'https://grokvshumans.com';
const nowSec = () => Math.floor(Date.now() / 1000);

// Offset (seconds) of America/Chicago from UTC at a given instant (-21600 in CST, -18000 in CDT).
export function chicagoOffset(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    .formatToParts(new Date(ms)).filter(x => x.type !== 'literal').map(x => [x.type, Number(x.value)]));
  return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000) / 1000;
}
// Next start (unix seconds) at weekday `dow` (0 = Sunday) and `hour`:00 Chicago time, strictly after `from`.
export function nextArenaStart(from = nowSec(), dow = 5, hour = 19) {
  for (let d = 0; d < 9; d++) {
    const local = new Date((from + chicagoOffset(from * 1000)) * 1000 + d * 86400000);   // Chicago wall clock as UTC fields
    if (local.getUTCDay() !== dow) continue;
    const wall = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour) / 1000;
    const t = wall - chicagoOffset(wall * 1000);
    const at = wall - chicagoOffset(t * 1000);   // DST-safe second pass
    if (at > from) return at;
  }
  return null;
}
export const arenaHours = env => Math.max(1, Math.min(168, Number(env.ARENA_HOURS || 48)));
export const slot = (env, from) => nextArenaStart(from, Number(env.ARENA_DOW ?? 5), Number(env.ARENA_HOUR ?? 19));

const EV = `SELECT e.id, e.post_id, e.starts_at, e.ends_at, p.headline, p.status post_status FROM arena_events e JOIN posts p ON p.id = e.post_id AND p.status IN ('pending','approved')`;
// {live, next, last} at time t. A live night whose post is still pending gets published now (approved_at = starts_at).
export async function arenaState(env, t = nowSec()) {
  if (!(await hasTable(env, 'arena_events'))) return { live: null, next: null, last: null };
  const [live, next, last] = await Promise.all([
    env.DB.prepare(`${EV} WHERE e.status = 'scheduled' AND e.starts_at <= ?1 AND e.ends_at > ?1 ORDER BY e.starts_at LIMIT 1`).bind(t).first(),
    env.DB.prepare(`${EV} WHERE e.status = 'scheduled' AND e.starts_at > ?1 ORDER BY e.starts_at LIMIT 1`).bind(t).first(),
    env.DB.prepare(`${EV} WHERE e.status = 'scheduled' AND e.ends_at <= ?1 AND e.ends_at > ?2 ORDER BY e.ends_at DESC LIMIT 1`).bind(t, t - 7 * 86400).first(),
  ]);
  if (live && live.post_status === 'pending') {
    await env.DB.prepare("UPDATE posts SET status = 'approved', approved_at = ?2 WHERE id = ?1 AND status = 'pending'").bind(live.post_id, live.starts_at).run();
    live.post_status = 'approved';
  }
  if (last) {
    const v = await env.DB.prepare("SELECT SUM(choice='grok') g, SUM(choice='human') h FROM votes WHERE item_type='post' AND item_id = ?1").bind(String(last.post_id)).first();
    last.votes = { grok: v?.g || 0, human: v?.h || 0 };
    last.winner = last.votes.grok > last.votes.human ? 'grok' : last.votes.human > last.votes.grok ? 'human' : 'tie';
  }
  const pub = e => e && { id: e.id, post_id: String(e.post_id), headline: e.headline, starts_at: e.starts_at, ends_at: e.ends_at, ...(e.votes ? { votes: e.votes, winner: e.winner } : {}) };
  return { live: pub(live), next: pub(next), last: pub(last) };
}
// {id, ends_at} of the post whose Arena Night is live now, or null; publishes it if it is still pending. One indexed query.
export async function liveArenaPost(env, t = nowSec()) {
  if (!(await hasTable(env, 'arena_events'))) return null;
  const r = await env.DB.prepare(`${EV} WHERE e.status = 'scheduled' AND e.starts_at <= ?1 AND e.ends_at > ?1 ORDER BY e.starts_at LIMIT 1`).bind(t).first();
  if (!r) return null;
  if (r.post_status === 'pending') await env.DB.prepare("UPDATE posts SET status = 'approved', approved_at = ?2 WHERE id = ?1 AND status = 'pending'").bind(r.post_id, r.starts_at).run();
  return { id: String(r.post_id), ends_at: r.ends_at };
}

// RFC 5545 calendar file for one event.
const icsTime = s => new Date(s * 1000).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = line => line.length <= 74 ? line : line.match(/.{1,74}/g).join('\r\n ');
export function arenaIcs(ev, t = nowSec()) {
  const url = `${SITE}/#p${ev.post_id}`;
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GrokVsHumans//Arena Night//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', `UID:arena-${ev.id}@grokvshumans.com`, `DTSTAMP:${icsTime(t)}`, `DTSTART:${icsTime(ev.starts_at)}`, `DTEND:${icsTime(ev.ends_at)}`,
    `SUMMARY:${icsText('Arena Night on Grok vs. Humans')}`,
    `DESCRIPTION:${icsText(`${ev.headline || 'This week\'s thread'}\nRead it and vote: who won, Grok or the human? Results show when voting closes.\n${url}`)}`,
    `URL:${url}`, 'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', `DESCRIPTION:${icsText('Arena Night is open: go vote')}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

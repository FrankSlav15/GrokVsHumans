// GET /api/arena -> {live, next, last}: this week's Arena Night (48-hour site-wide vote on one thread).
// live: tallies are hidden in the feed until ends_at. last: the result of a night that ended in the past 7 days.
import { json, now } from '../../server/lib.js';
import { arenaState } from '../../server/arena.js';

export async function onRequestGet({ env }) {
  const s = await arenaState(env, now());
  return json({ ...s, now: now() }, 200, { 'Cache-Control': 'public, max-age=30, s-maxage=60' });
}

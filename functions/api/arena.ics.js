// GET /api/arena.ics -> calendar file for the live or next Arena Night ("Add to calendar" on the site).
import { now } from '../../server/lib.js';
import { arenaState, arenaIcs } from '../../server/arena.js';

export async function onRequestGet({ env }) {
  const s = await arenaState(env, now()), ev = s.live || s.next;
  if (!ev) return new Response('No Arena Night is scheduled yet.\n', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=60' } });
  return new Response(arenaIcs(ev), { headers: { 'Content-Type': 'text/calendar; charset=utf-8',
    'Content-Disposition': `attachment; filename="arena-night-${ev.id}.ics"`, 'Cache-Control': 'public, max-age=300' } });
}

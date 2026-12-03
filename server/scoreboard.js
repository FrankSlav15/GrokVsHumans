// Scoreboard and Thread of the Day (Phase 1). Pure helpers; /api/scoreboard feeds them from D1.
// Wins come from X-verified votes only: a thread is a Grok win when Grok has more verified votes, a Human win
// when the human side has more; ties and unvoted threads count for neither.
export function tally(rows) {
  const s = { grok_wins: 0, human_wins: 0, ties: 0, unvoted: 0, grok_votes: 0, human_votes: 0, threads: rows.length };
  for (const r of rows) {
    const g = Number(r.g || 0), h = Number(r.h || 0);
    s.grok_votes += g; s.human_votes += h;
    if (!g && !h) s.unvoted++; else if (g > h) s.grok_wins++; else if (h > g) s.human_wins++; else s.ties++;
  }
  return s;
}
// YYYY-MM-DD in America/Chicago (the owner's day).
export const chicagoDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
// Thread of the Day: rotate through the top 14 recent threads (verified votes, likes, comments, then newest),
// one per Chicago day. Deterministic, so every visitor and every edge sees the same pick with no writes.
export function pickTotd(rows, dayStr) {
  if (!rows.length) return null;
  const score = r => Number(r.g || 0) + Number(r.h || 0) + 2 * Number(r.l || 0) + 3 * Number(r.n || 0);
  const top = [...rows].sort((a, b) => score(b) - score(a) || b.approved_at - a.approved_at || b.id - a.id).slice(0, 14)
    .sort((a, b) => a.id - b.id);
  const n = Math.floor(Date.parse(dayStr + 'T12:00:00Z') / 86400000);
  return top[((n % top.length) + top.length) % top.length];
}

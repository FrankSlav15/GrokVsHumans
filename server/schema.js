// True once a migration's table exists. Cached only after it is true, so code deployed before its migration
// keeps working (the feature stays off) and turns on by itself after `wrangler d1 migrations apply`.
const ready = new Set();
export async function hasTable(env, name) {
  if (ready.has(name)) return true;
  try {
    if (await env.DB.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?1").bind(name).first()) ready.add(name);
  } catch {}
  return ready.has(name);
}

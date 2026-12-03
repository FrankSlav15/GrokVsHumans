-- Guest votes (Phase 1): anyone can vote on a post without signing in. Kept apart from votes (X-verified):
-- rankings, Hall of Fame, the win tabs and the scoreboard use verified votes only. voter = SHA-256 of a random
-- first-party cookie (__Host-gvh_guest); ip_hash = SHA-256(IP + UTC day), used only for rate limits.
-- On sign-in the browser's guest votes move into votes (signed-in votes win) and the rows are deleted.
CREATE TABLE IF NOT EXISTS guest_votes (
  item_id TEXT NOT NULL,
  voter TEXT NOT NULL,
  choice TEXT NOT NULL CHECK (choice IN ('grok','human')),
  ip_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (item_id, voter)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_guest_votes_item ON guest_votes(item_id);
CREATE INDEX IF NOT EXISTS idx_guest_votes_voter ON guest_votes(voter);

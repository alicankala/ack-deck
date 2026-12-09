CREATE TABLE IF NOT EXISTS deck_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  state_json TEXT NOT NULL DEFAULT '{}',
  active_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO deck_state(id, state_json, active_until, updated_at) VALUES (1, '{}', 0, 0);

CREATE TABLE IF NOT EXISTS deck_commands (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  value INTEGER,
  created_at INTEGER NOT NULL,
  acked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_deck_commands_pending ON deck_commands(acked_at, created_at);

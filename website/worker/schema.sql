-- Cloudflare D1 schema for Replacer Portal, licensing webhooks, and rate limiting.
-- Free tier friendly: no credit card required, real SQLite atomic updates.

CREATE TABLE IF NOT EXISTS accounts (
  email_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  data_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backup_chunks (
  email_hash TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  chunk_data TEXT NOT NULL,
  PRIMARY KEY (email_hash, chunk_index),
  FOREIGN KEY (email_hash) REFERENCES accounts(email_hash) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS webhook_events (
  event_hash TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('pending', 'completed', 'failed')),
  provider TEXT NOT NULL,
  event_type TEXT NOT NULL,
  license_id TEXT,
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_hash TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_status ON webhook_events(status);

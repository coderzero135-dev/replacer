use rusqlite::Connection;

use crate::error::StorageError;

pub const CURRENT_SCHEMA_VERSION: i64 = 8;

const MIGRATION_V8_SQL: &str = r#"
ALTER TABLE macros ADD COLUMN paste_mode TEXT
    CHECK (paste_mode IS NULL OR paste_mode IN ('auto', 'collective_paste', 'keystroke'));
"#;

const MIGRATION_V7_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS app_overrides (
    app_id TEXT PRIMARY KEY,
    strength TEXT CHECK (strength IS NULL OR strength IN ('conservative', 'balanced', 'bold')),
    macro_groups TEXT,
    grammar INTEGER CHECK (grammar IS NULL OR grammar IN (0, 1)),
    pill INTEGER CHECK (pill IS NULL OR pill IN (0, 1))
);
"#;

const MIGRATION_V1_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS macros (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trigger TEXT NOT NULL UNIQUE,
    body TEXT NOT NULL,
    "group" TEXT NOT NULL DEFAULT 'All',
    expand_on TEXT NOT NULL DEFAULT 'space'
        CHECK (expand_on IN ('space', 'tab', 'instantly')),
    use_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS words (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    word TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS app_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    app_id TEXT NOT NULL UNIQUE,
    mode TEXT NOT NULL CHECK (mode IN ('on', 'suggest_only', 'off'))
);

CREATE TABLE IF NOT EXISTS fixes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    typed TEXT,
    result TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('macro', 'autocorrect', 'casing', 'punctuation', 'suggestion_accepted'))
);
CREATE INDEX IF NOT EXISTS idx_fixes_ts ON fixes(ts DESC);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS learned_ngrams (
    prev2 TEXT NOT NULL DEFAULT '',
    prev1 TEXT NOT NULL DEFAULT '',
    next_word TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (prev2, prev1, next_word)
);
"#;

/// Applies pending SQLite schema migrations atomically and records versions in `schema_migrations`.
pub fn apply_migrations(conn: &mut Connection, now_ts: i64) -> Result<i64, StorageError> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            applied_at INTEGER NOT NULL
        );",
    )?;

    let current: i64 = conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |row| row.get(0),
    )?;

    if current < 1 {
        let tx = conn.transaction()?;
        tx.execute_batch(MIGRATION_V1_SQL)?;
        tx.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
            rusqlite::params![1_i64, now_ts],
        )?;
        tx.commit()?;
    }

    if current < 7 {
        let tx = conn.transaction()?;
        tx.execute_batch(MIGRATION_V7_SQL)?;
        tx.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
            rusqlite::params![7_i64, now_ts],
        )?;
        tx.commit()?;
    }

    if current < 8 {
        let tx = conn.transaction()?;
        tx.execute_batch(MIGRATION_V8_SQL)?;
        tx.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
            rusqlite::params![8_i64, now_ts],
        )?;
        tx.commit()?;
    }

    Ok(CURRENT_SCHEMA_VERSION)
}

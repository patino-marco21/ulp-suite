import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'
import bcrypt from 'bcryptjs'
import { normalizeDomainInput } from '@/lib/domain-match'

const DB_PATH = process.env.SQLITE_PATH || path.join(process.cwd(), 'data', 'ulp.db')

const globalForDb = global as unknown as { _sqliteDb: Database.Database | undefined }

function getDb(): Database.Database {
  if (globalForDb._sqliteDb) return globalForDb._sqliteDb

  const dir = path.dirname(DB_PATH)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })

  const db = new Database(DB_PATH)
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')   // safe with WAL; faster than FULL
  db.pragma('busy_timeout = 5000')    // wait up to 5 s before SQLITE_BUSY
  db.pragma('foreign_keys = ON')
  initSchema(db)
  globalForDb._sqliteDb = db
  return db
}

function initSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT,
      role TEXT NOT NULL DEFAULT 'admin' CHECK(role IN ('admin','analyst')),
      is_active INTEGER NOT NULL DEFAULT 1,
      totp_secret TEXT,
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      backup_codes TEXT,
      preferences TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS api_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'analyst' CHECK(role IN ('admin','analyst')),
      rate_limit INTEGER NOT NULL DEFAULT 100,
      rate_limit_window INTEGER NOT NULL DEFAULT 60,
      is_active INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT,
      last_used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS api_request_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      api_key_id INTEGER NOT NULL,
      endpoint TEXT NOT NULL,
      method TEXT NOT NULL,
      status_code INTEGER NOT NULL DEFAULT 200,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      user_email TEXT,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT,
      details TEXT NOT NULL DEFAULT '{}',
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key_name TEXT UNIQUE NOT NULL,
      value TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS domain_monitors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      domains TEXT NOT NULL DEFAULT '[]',
      match_mode TEXT NOT NULL DEFAULT 'both' CHECK(match_mode IN ('credential','url','both')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER,
      last_triggered_at TEXT,
      total_alerts INTEGER NOT NULL DEFAULT 0,
      rescan_mode TEXT NOT NULL DEFAULT 'dedup' CHECK(rescan_mode IN ('dedup','digest')),
      rescan_interval_hours INTEGER NOT NULL DEFAULT 24,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS monitor_webhooks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      secret TEXT,
      headers TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER,
      last_triggered_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS monitor_webhook_map (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monitor_id INTEGER NOT NULL,
      webhook_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (monitor_id) REFERENCES domain_monitors(id) ON DELETE CASCADE,
      FOREIGN KEY (webhook_id) REFERENCES monitor_webhooks(id) ON DELETE CASCADE,
      UNIQUE(monitor_id, webhook_id)
    );

    CREATE TABLE IF NOT EXISTS monitor_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monitor_id INTEGER NOT NULL,
      webhook_id INTEGER NOT NULL,
      source_file TEXT,
      matched_domain TEXT NOT NULL,
      match_type TEXT NOT NULL DEFAULT 'credential_email',
      credential_match_count INTEGER NOT NULL DEFAULT 0,
      url_match_count INTEGER NOT NULL DEFAULT 0,
      payload_sent TEXT,
      status TEXT NOT NULL DEFAULT 'success' CHECK(status IN ('success','failed','retrying')),
      http_status INTEGER,
      error_message TEXT,
      retry_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (monitor_id) REFERENCES domain_monitors(id) ON DELETE CASCADE,
      FOREIGN KEY (webhook_id) REFERENCES monitor_webhooks(id) ON DELETE CASCADE
    );

    -- Tracks individual credential fingerprints that have already triggered alerts.
    -- Prevents duplicate webhook deliveries when the same credential appears in multiple uploads.
    -- fingerprint is a 16-char hex string (first 8 bytes of SHA-256).
    CREATE TABLE IF NOT EXISTS monitor_credential_seen (
      monitor_id  INTEGER NOT NULL,
      fingerprint TEXT NOT NULL,
      seen_at     TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (monitor_id, fingerprint)
    );

    -- Per-admin "last looked at this monitor's matches" cursor. Compared
    -- against monitor_credential_seen.seen_at to flag which matches are new
    -- since a given admin's last view. Deliberately keyed per (monitor_id,
    -- user_id) rather than a single column on domain_monitors — unread state
    -- is per-admin, not shared.
    CREATE TABLE IF NOT EXISTS monitor_views (
      monitor_id     INTEGER NOT NULL,
      user_id        INTEGER NOT NULL,
      last_viewed_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (monitor_id, user_id),
      FOREIGN KEY (monitor_id) REFERENCES domain_monitors(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS monitor_matches (
      monitor_id  INTEGER NOT NULL,
      url         TEXT NOT NULL,
      email       TEXT NOT NULL,
      password    TEXT NOT NULL,
      domain      TEXT NOT NULL,
      fetched_at  TEXT NOT NULL,
      PRIMARY KEY (monitor_id, url, email, password),
      FOREIGN KEY (monitor_id) REFERENCES domain_monitors(id) ON DELETE CASCADE
    );

    -- Tracks the most recent rescan attempt per monitor, independent of
    -- domain_monitors.last_triggered_at (which only ever advances on
    -- success). last_success_at is separate from attempted_at so a monitor
    -- with zero genuine matches still has a timestamp to show — there are no
    -- monitor_matches rows to read one off in that case.
    CREATE TABLE IF NOT EXISTS monitor_rescan_status (
      monitor_id      INTEGER PRIMARY KEY,
      status          TEXT NOT NULL CHECK(status IN ('ok', 'failed')),
      error           TEXT,
      attempted_at    TEXT NOT NULL,
      last_success_at TEXT,
      FOREIGN KEY (monitor_id) REFERENCES domain_monitors(id) ON DELETE CASCADE
    );

    -- Named data breach catalog (HIBP-compatible schema).
    -- Populated via HIBP sync or manually created for non-HIBP sources.
    CREATE TABLE IF NOT EXISTS breaches (
      id                   INTEGER PRIMARY KEY AUTOINCREMENT,
      breach_name          TEXT UNIQUE NOT NULL,
      title                TEXT NOT NULL,
      domain               TEXT NOT NULL DEFAULT '',
      breach_date          TEXT NOT NULL DEFAULT '',
      pwn_count            INTEGER NOT NULL DEFAULT 0,
      description          TEXT NOT NULL DEFAULT '',
      logo_path            TEXT NOT NULL DEFAULT '',
      data_classes         TEXT NOT NULL DEFAULT '[]',
      is_verified          INTEGER NOT NULL DEFAULT 0,
      is_fabricated        INTEGER NOT NULL DEFAULT 0,
      is_sensitive         INTEGER NOT NULL DEFAULT 0,
      is_spam_list         INTEGER NOT NULL DEFAULT 0,
      is_malware           INTEGER NOT NULL DEFAULT 0,
      is_stealer_log       INTEGER NOT NULL DEFAULT 0,
      is_mega_dump         INTEGER NOT NULL DEFAULT 0,
      source_file_patterns TEXT NOT NULL DEFAULT '[]',
      created_at           TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at           TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Maps each uploaded source file to the breach it belongs to.
    -- 'manual' entries always take priority over auto-detected ones.
    CREATE TABLE IF NOT EXISTS source_breach_map (
      source_file  TEXT PRIMARY KEY,
      breach_name  TEXT NOT NULL,
      confidence   REAL NOT NULL DEFAULT 1.0,
      match_method TEXT NOT NULL DEFAULT 'manual',
      matched_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Feed intelligence: named category groups (e.g. "Exploit DBs", "Paste Sites")
    CREATE TABLE IF NOT EXISTS feed_categories (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT NOT NULL,
      slug       TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Feed intelligence: individual RSS/Atom sources scoped to a category
    CREATE TABLE IF NOT EXISTS feed_sources (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id     INTEGER NOT NULL,
      name            TEXT NOT NULL,
      rss_url         TEXT NOT NULL,
      last_fetched_at TEXT,
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES feed_categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS webhook_outbox (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      monitor_id       INTEGER NOT NULL,
      webhook_id       INTEGER NOT NULL,
      payload          TEXT    NOT NULL,
      source_file      TEXT    NOT NULL,
      matched_domain   TEXT    NOT NULL,
      cred_count       INTEGER NOT NULL DEFAULT 0,
      status           TEXT    NOT NULL DEFAULT 'pending',
      attempt_count    INTEGER NOT NULL DEFAULT 1,
      next_attempt_at  TEXT    NOT NULL,
      last_error       TEXT,
      created_at       TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at       TEXT    NOT NULL DEFAULT (datetime('now'))
    );
  `)

  // Index for the outbox worker's hot-path query
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_webhook_outbox_status_next
      ON webhook_outbox (status, next_attempt_at)
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS processing_jobs (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      source        TEXT    NOT NULL,
      filename      TEXT    NOT NULL,
      status        TEXT    NOT NULL,
      imported      INTEGER NOT NULL DEFAULT 0,
      skipped       INTEGER NOT NULL DEFAULT 0,
      duration_ms   INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      breach_name   TEXT,
      created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
    )
  `)

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_processing_jobs_created
      ON processing_jobs (id DESC)
  `)

  // Novelty-aware ingest: distinct credentials of a file that the table already held. Additive, so older rows read 0
  // (idempotent -- the catch swallows "duplicate column", like the ALTERs below).
  try { db.exec(`ALTER TABLE processing_jobs ADD COLUMN known INTEGER NOT NULL DEFAULT 0`) } catch {}

  // Ingest quality gate (lib/ingest-quality-gate.ts): the JSON report of a held or warned import. Additive, like `known` above.
  try { db.exec(`ALTER TABLE processing_jobs ADD COLUMN gate_report TEXT`) } catch {}

  // Where an import's time went (lib/phase-timings.ts): the parse wait, the existence check, the writes. Additive, so older rows read 0.
  try { db.exec(`ALTER TABLE processing_jobs ADD COLUMN parse_ms INTEGER NOT NULL DEFAULT 0`) } catch {}
  try { db.exec(`ALTER TABLE processing_jobs ADD COLUMN check_ms INTEGER NOT NULL DEFAULT 0`) } catch {}
  try { db.exec(`ALTER TABLE processing_jobs ADD COLUMN insert_ms INTEGER NOT NULL DEFAULT 0`) } catch {}
  // The wait for the process-wide commit lock, which is in none of the three above (2026-11-06). Additive; older rows read 0.
  try { db.exec(`ALTER TABLE processing_jobs ADD COLUMN lock_wait_ms INTEGER NOT NULL DEFAULT 0`) } catch {}

  // What an import did with the lines of its file (lib/import-summary.ts): the rows that repeat inside the file, and a note when the same-name check skipped the whole
  // file. Additive and nullable: an older row reads NULL, "not recorded", where 0 would claim a measurement.
  try { db.exec(`ALTER TABLE processing_jobs ADD COLUMN repeats INTEGER`) } catch {}
  try { db.exec(`ALTER TABLE processing_jobs ADD COLUMN note TEXT`) } catch {}

  // Which key an import matched on (lib/norm-key-ready.ts): 'norm' or 'exact'. Additive and nullable: a job from before the normalised key reads NULL, which means the exact key.
  try { db.exec(`ALTER TABLE processing_jobs ADD COLUMN match_key TEXT`) } catch {}

  // One-shot releases of held files (lib/ingest-gate-store.ts): an admin pressed Release; the next claim of that file name consumes the row.
  db.exec(`
    CREATE TABLE IF NOT EXISTS gate_overrides (
      filename   TEXT PRIMARY KEY,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `)

  // Marks on the Site Counts page (lib/site-marks.ts): a status and a note per site, kept under the host the counts name. Additive, so an image that does
  // not know the table ignores it. The status is checked in code, so a fourth one needs no migration; the CHECK only keeps a row from being empty.
  db.exec(`
    CREATE TABLE IF NOT EXISTS site_marks (
      host       TEXT PRIMARY KEY,
      status     TEXT,
      note       TEXT,
      updated_by TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (status IS NOT NULL OR note IS NOT NULL)
    )
  `)

  // The Site Directory (lib/site-directory.ts): every site that was counted, under the host the counts name, with the numbers of its last all-time count,
  // the fingerprint of the live table those numbers were made against (counted_fp: a site is out of date when it is not the present one) and, once asked
  // for, the split of its logins by type. Additive, so an image that does not know the table ignores it.
  db.exec(`
    CREATE TABLE IF NOT EXISTS site_directory (
      host            TEXT PRIMARY KEY,
      first_added_at  TEXT NOT NULL DEFAULT (datetime('now')),
      last_counted_at TEXT,
      times_counted   INTEGER NOT NULL DEFAULT 0,
      row_count       INTEGER,
      host_count      INTEGER,
      subdomain_count INTEGER,
      subdomains      INTEGER,
      top_subdomains  TEXT,
      counted_at      TEXT,
      counted_fp      TEXT,
      count_error     TEXT,
      bd_email        INTEGER,
      bd_phone        INTEGER,
      bd_username     INTEGER,
      bd_other        INTEGER,
      bd_at           TEXT,
      bd_fp           TEXT,
      paths           TEXT,
      paths_with      INTEGER,
      paths_none      INTEGER,
      paths_junk      INTEGER,
      paths_at        TEXT
    )
  `)
  // The paths with the most rows (lib/site-directory-paths.ts), worked out when a directory row is opened: the top paths as JSON, and how many of the site's rows
  // have a path, have none (the host only) or were left out. Added to a directory that was made before them; idempotent like the ALTERs below.
  for (const column of ['paths TEXT', 'paths_with INTEGER', 'paths_none INTEGER', 'paths_junk INTEGER', 'paths_at TEXT']) {
    try { db.exec(`ALTER TABLE site_directory ADD COLUMN ${column}`) } catch {}
  }

  // How many of a site's rows sit on what looks like a logged-in value page — /balance, /portfolio, /holdings, /wallet, /funds... with login/signup/
  // checkout-style paths excluded (lib/site-directory-value-pages.ts). Worked out alongside the paths (same opening, same Refresh), a rough signal kept
  // for the "Holds value" tag group, not a hard count of real balances. Idempotent like the ALTERs above.
  for (const column of ['value_pages INTEGER', 'value_pages_at TEXT']) {
    try { db.exec(`ALTER TABLE site_directory ADD COLUMN ${column}`) } catch {}
  }

  // Categories on the Site Directory page (lib/site-categories.ts): one per site, kept under the host the counts name, apart from site_directory so that
  // removing a site from the directory does not throw away the work of sorting it. `source` says whether a person or the one-off seed put it there, so a
  // seed never overwrites a choice. The category is checked in code against a list, so a new one needs no migration. Additive, so an image that does not
  // know the table ignores it.
  db.exec(`
    CREATE TABLE IF NOT EXISTS site_categories (
      host       TEXT PRIMARY KEY,
      category   TEXT NOT NULL,
      source     TEXT NOT NULL DEFAULT 'manual',
      updated_by TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `)

  // Tags on the Site Directory page (lib/site-tags.ts): any number per site, kept under the host the counts name, apart from site_directory for the same
  // reason as the categories (removing a site does not throw away the work of tagging it). One row per site and tag; `source` says whether a person or a
  // one-off seed put it there. The tag is checked in code against a list, so a new one needs no migration. Additive, so an image that does not know the
  // table ignores it.
  db.exec(`
    CREATE TABLE IF NOT EXISTS site_tags (
      host       TEXT NOT NULL,
      tag        TEXT NOT NULL,
      source     TEXT NOT NULL DEFAULT 'manual',
      updated_by TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (host, tag)
    )
  `)
  db.exec(`CREATE INDEX IF NOT EXISTS idx_site_tags_tag ON site_tags (tag, host)`)

  // Add rescan columns to existing databases (idempotent — catch swallows "duplicate column" errors)
  try { db.exec(`ALTER TABLE domain_monitors ADD COLUMN rescan_mode TEXT NOT NULL DEFAULT 'dedup' CHECK(rescan_mode IN ('dedup','digest'))`) } catch {}
  try { db.exec(`ALTER TABLE domain_monitors ADD COLUMN rescan_interval_hours INTEGER NOT NULL DEFAULT 24`) } catch {}

  // One-time-in-effect, idempotent: re-normalize any monitor domains stored
  // before normalizeDomainInput existed (trailing slash/path/scheme). No-op
  // once a monitor's domains are already normalized — safe to run every
  // startup, matches this file's existing un-gated-idempotent-ALTER style.
  {
    const monitorRows = db.prepare(`SELECT id, domains FROM domain_monitors`).all() as Array<{ id: number; domains: string }>
    for (const row of monitorRows) {
      let domains: string[]
      try { domains = JSON.parse(row.domains) } catch { continue }
      const normalized = domains.map(normalizeDomainInput)
      if (JSON.stringify(normalized) !== JSON.stringify(domains)) {
        db.prepare(`UPDATE domain_monitors SET domains = ? WHERE id = ?`).run(JSON.stringify(normalized), row.id)
      }
    }
  }

  // Migrate monitor_credential_seen.fingerprint INTEGER → TEXT (v2 fingerprint is 16-char hex).
  // SQLite doesn't support ALTER COLUMN, so we check the type and recreate if needed.
  // Data loss is acceptable — fingerprints regenerate on next monitor scan (monitors re-alert once).
  try {
    const cols = db.prepare(`PRAGMA table_info(monitor_credential_seen)`).all() as Array<{ name: string; type: string }>
    const fpCol = cols.find(c => c.name === 'fingerprint')
    if (fpCol && fpCol.type.toUpperCase() === 'INTEGER') {
      db.exec(`
        DROP TABLE monitor_credential_seen;
        CREATE TABLE IF NOT EXISTS monitor_credential_seen (
          monitor_id  INTEGER NOT NULL,
          fingerprint TEXT NOT NULL,
          seen_at     TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (monitor_id, fingerprint)
        );
      `)
    }
  } catch {}

  // Default app settings
  const settingsInsert = db.prepare(
    `INSERT OR IGNORE INTO app_settings (key_name, value, description) VALUES (?, ?, ?)`
  )
  settingsInsert.run('upload_max_file_size', '10737418240', 'Max upload size in bytes (10GB default)')
  settingsInsert.run('upload_api_concurrency', '2', 'Max concurrent API upload jobs')
  settingsInsert.run('upload_temp_cleanup_hours', '24', 'Orphan temp file retention in hours')

  seedDefaultAdmin(db)
}

/**
 * Seed the default admin user from env if no users exist yet.
 *
 * Wrapped in an IMMEDIATE transaction (not the default deferred one) so
 * concurrent callers against the same DB file — e.g. multiple processes
 * racing on first boot — can't both observe count===0 and both attempt the
 * insert. IMMEDIATE acquires the write lock before the SELECT runs, so a
 * second caller either sees the first caller's completed insert (count===1,
 * skips) or blocks up to busy_timeout and throws SQLITE_BUSY — never a
 * UNIQUE constraint failure from racing past a stale read.
 */
export function seedDefaultAdmin(db: Database.Database): void {
  const seed = db.transaction(() => {
    const count = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c
    if (count === 0) {
      const email = process.env.ADMIN_EMAIL || 'admin@ulp.local'
      const raw   = process.env.ADMIN_PASSWORD || 'admin'

      // SECURITY: warn loudly when the default password is still in use so it's
      // visible in Docker logs on every startup.  This does NOT block startup —
      // the seeded account is needed for first login — but you MUST change the
      // password immediately after.
      if (!process.env.ADMIN_PASSWORD || raw === 'admin') {
        console.warn(
          '[SECURITY WARNING] ADMIN_PASSWORD is unset or still "admin". ' +
          'Set a strong password in .env and restart, then change it in the UI.'
        )
      }

      const hash = bcrypt.hashSync(raw, 12)
      db.prepare(
        `INSERT INTO users (email, password_hash, name, role) VALUES (?, ?, ?, 'admin')`
      ).run(email, hash, 'Admin')
    }
  })
  seed.immediate()
}

// ─── Query helpers ────────────────────────────────────────────────────────────

export function dbQuery(sql: string, params: unknown[] = []): unknown[] {
  return getDb().prepare(sql).all(params)
}

export function dbGet(sql: string, params: unknown[] = []): unknown | undefined {
  return getDb().prepare(sql).get(params)
}

export function dbRun(sql: string, params: unknown[] = []): { lastId: number; changes: number } {
  const r = getDb().prepare(sql).run(params)
  return { lastId: Number(r.lastInsertRowid), changes: r.changes }
}

/** Run a function inside a SQLite transaction.  Commits on success, rolls back on throw. */
export function dbTransaction<T>(fn: () => T): T {
  return getDb().transaction(fn)()
}

export function dbExec(sql: string): void {
  getDb().exec(sql)
}

/**
 * Write a consistent snapshot of the live database (WAL included) to `destPath`, using SQLite's online
 * backup API: safe while the app is reading and writing, unlike copying ulp.db by hand.
 */
export function backupDb(destPath: string): Promise<unknown> {
  return getDb().backup(destPath)
}

// Ensure the DB is initialised (idempotent - safe to call at startup)
export function ensureDb(): void {
  getDb()
}

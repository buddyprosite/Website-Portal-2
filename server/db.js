const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(path.join(dir, 'portal.db'));

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS rentals(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  expires_at INTEGER NOT NULL,
  paused INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS languages(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS filters(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  language_id INTEGER NOT NULL REFERENCES languages(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 1,
  option TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  shows TEXT NOT NULL DEFAULT 'code',
  link_hint TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS logs(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  event TEXT NOT NULL,
  email TEXT,
  detail TEXT,
  ip TEXT
);
CREATE INDEX IF NOT EXISTS logs_ts ON logs(ts);
`);

function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const DEFAULTS = {
  brand: 'Buddy Pro',
  window_minutes: '5',
  refresh_seconds: '5',
  keep_minutes: '10',
  expiring_days: '3',
  support_url: 'https://t.me/buddynfpro',
  support_label: 'Support',
  sender_filter: 'netflix',
  gmail_user: '',
  gmail_pass_enc: '',
};

const getStmt = db.prepare('SELECT value FROM settings WHERE key = ?');
const setStmt = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');

function getSetting(key) {
  const row = getStmt.get(key);
  if (row) return row.value;
  return DEFAULTS[key] !== undefined ? DEFAULTS[key] : null;
}
function setSetting(key, value) {
  setStmt.run(key, String(value));
}
function getInt(key) {
  return parseInt(getSetting(key), 10);
}

const insLog = db.prepare('INSERT INTO logs(ts,event,email,detail,ip) VALUES(?,?,?,?,?)');
function log(event, email, detail, ip) {
  try {
    insLog.run(Date.now(), event, email || null, detail || null, ip || null);
  } catch (e) {
    console.error('log failed', e.message);
  }
}
function pruneLogs() {
  db.prepare('DELETE FROM logs WHERE ts < ?').run(Date.now() - 30 * 86400000);
  db.exec('DELETE FROM logs WHERE id NOT IN (SELECT id FROM logs ORDER BY id DESC LIMIT 5000)');
}

module.exports = { db, tx, getSetting, setSetting, getInt, log, pruneLogs, DEFAULTS };

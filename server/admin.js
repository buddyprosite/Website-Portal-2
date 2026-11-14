const express = require('express');
const { db, tx, getSetting, setSetting, getInt, log } = require('./db');
const auth = require('./auth');
const { watcher, testConnection } = require('./mail');
const { invalidate, isMatched } = require('./results');

const router = express.Router();
const DAY = 86400000;
const MAX_WINDOW = 10;
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

router.post('/login', auth.loginHandler('admin'));
router.post('/logout', (req, res) => {
  auth.clear(res, 'admin');
  res.json({ ok: true });
});
router.get('/session', (req, res) => res.json({ ok: auth.isAuthed(req, 'admin') }));

router.use(auth.requireRole('admin'));

function intIn(v, min, max, name) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${name} must be between ${min} and ${max}.`);
  return n;
}
const wrap = (fn) => (req, res) => {
  try {
    fn(req, res);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
};

function describe(row, soonDays) {
  const now = Date.now();
  let status = 'active';
  if (row.paused) status = 'paused';
  else if (row.expires_at <= now) status = 'expired';
  const daysLeft = Math.ceil((row.expires_at - now) / DAY);
  return {
    id: row.id,
    email: row.email,
    expiresAt: row.expires_at,
    status,
    daysLeft,
    expiringSoon: status === 'active' && row.expires_at - now <= soonDays * DAY,
  };
}

/* ---------- rentals ---------- */
router.get('/rentals', wrap((req, res) => {
  const soon = getInt('expiring_days');
  const all = db.prepare('SELECT * FROM rentals ORDER BY expires_at ASC, email ASC').all().map((r) => describe(r, soon));
  const counts = { total: all.length, active: 0, expiring: 0, expired: 0, paused: 0 };
  for (const r of all) {
    if (r.status === 'active') counts.active++;
    if (r.expiringSoon) counts.expiring++;
    if (r.status === 'expired') counts.expired++;
    if (r.status === 'paused') counts.paused++;
  }
  res.json({ counts, rentals: all });
}));

router.post('/rentals', wrap((req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!EMAIL_OK.test(email)) throw new Error('Enter a valid email address.');
  const days = intIn(req.body.days, 1, 3650, 'Days');
  if (db.prepare('SELECT 1 FROM rentals WHERE email = ?').get(email)) throw new Error('That email is already added.');
  const now = Date.now();
  db.prepare('INSERT INTO rentals(email, expires_at, paused, created_at) VALUES(?,?,0,?)').run(email, now + days * DAY, now);
  res.json({ ok: true });
}));

function parseBulk(text, defaultDays) {
  const valid = [];
  const invalid = [];
  const seen = new Set();
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const tokens = line.split(/[\s,;]+/).filter(Boolean);
    const emails = tokens.filter((t) => t.includes('@'));
    const nums = tokens.filter((t) => /^\d+$/.test(t));
    const own = emails.length === 1 && nums.length === 1 ? parseInt(nums[0], 10) : null;
    for (const e of emails) {
      const email = e.toLowerCase();
      if (!EMAIL_OK.test(email)) { invalid.push(e); continue; }
      if (seen.has(email)) continue;
      seen.add(email);
      const days = own !== null ? own : defaultDays;
      if (days < 1 || days > 3650) { invalid.push(`${e} (days must be 1 to 3650)`); continue; }
      valid.push({ email, days });
    }
    if (!emails.length) invalid.push(line);
  }
  const has = db.prepare('SELECT 1 FROM rentals WHERE email = ?');
  for (const v of valid) v.duplicate = !!has.get(v.email);
  return { valid, invalid };
}

router.post('/rentals/bulk/preview', wrap((req, res) => {
  const days = intIn(req.body.days, 1, 3650, 'Days');
  res.json(parseBulk(req.body.text, days));
}));

router.post('/rentals/bulk', wrap((req, res) => {
  const days = intIn(req.body.days, 1, 3650, 'Days');
  const mode = req.body.duplicates === 'extend' ? 'extend' : 'skip';
  const { valid, invalid } = parseBulk(req.body.text, days);
  const now = Date.now();
  let added = 0;
  let extended = 0;
  let skipped = 0;
  tx(() => {
    const ins = db.prepare('INSERT INTO rentals(email, expires_at, paused, created_at) VALUES(?,?,0,?)');
    const ext = db.prepare('UPDATE rentals SET expires_at = (CASE WHEN expires_at > ? THEN expires_at ELSE ? END) + ? WHERE email = ?');
    for (const v of valid) {
      if (v.duplicate) {
        if (mode === 'extend') { ext.run(now, now, v.days * DAY, v.email); extended++; } else skipped++;
      } else {
        ins.run(v.email, now + v.days * DAY, now);
        added++;
      }
    }
  });
  res.json({ added, extended, skipped, invalid: invalid.length });
}));

router.post('/rentals/action', wrap((req, res) => {
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map((n) => parseInt(n, 10)).filter(Number.isFinite);
  if (!ids.length) throw new Error('Select at least one rental.');
  const action = req.body.action;
  const now = Date.now();
  let days = 0;
  if (action === 'extend') days = intIn(req.body.days, 1, 3650, 'Days');
  tx(() => {
    for (const id of ids) {
      if (action === 'extend') db.prepare('UPDATE rentals SET expires_at = (CASE WHEN expires_at > ? THEN expires_at ELSE ? END) + ? WHERE id = ?').run(now, now, days * DAY, id);
      else if (action === 'pause') db.prepare('UPDATE rentals SET paused = 1 WHERE id = ?').run(id);
      else if (action === 'resume') db.prepare('UPDATE rentals SET paused = 0 WHERE id = ?').run(id);
      else if (action === 'delete') db.prepare('DELETE FROM rentals WHERE id = ?').run(id);
      else throw new Error('Unknown action.');
    }
  });
  res.json({ ok: true, count: ids.length });
}));

/* ---------- languages ---------- */
router.get('/languages', wrap((req, res) => {
  const langs = db.prepare('SELECT * FROM languages ORDER BY position, id').all();
  const fl = db.prepare('SELECT * FROM filters WHERE language_id = ? ORDER BY position, id');
  res.json(
    langs.map((l) => ({
      name: l.name,
      enabled: !!l.enabled,
      filters: fl.all(l.id).map((f) => ({
        enabled: !!f.enabled,
        option: f.option,
        subject: f.subject,
        body: f.body,
        shows: f.shows,
        linkHint: f.link_hint,
      })),
    }))
  );
}));

router.put('/languages', wrap((req, res) => {
  const langs = req.body;
  if (!Array.isArray(langs)) throw new Error('Invalid data.');
  for (const l of langs) {
    if (!String(l.name || '').trim()) throw new Error('Every language needs a name.');
    for (const f of l.filters || []) {
      if (!String(f.option || '').trim()) throw new Error(`A filter in ${l.name} has no option name.`);
      if (!String(f.subject || '').trim()) throw new Error(`"${f.option}" in ${l.name} needs subject text.`);
      if (f.shows !== 'code' && f.shows !== 'link') throw new Error(`"${f.option}" must show Code or Link.`);
    }
  }
  tx(() => {
    db.exec('DELETE FROM filters');
    db.exec('DELETE FROM languages');
    const insL = db.prepare('INSERT INTO languages(name, enabled, position) VALUES(?,?,?)');
    const insF = db.prepare('INSERT INTO filters(language_id, enabled, option, subject, body, shows, link_hint, position) VALUES(?,?,?,?,?,?,?,?)');
    langs.forEach((l, li) => {
      const id = insL.run(String(l.name).trim().slice(0, 60), l.enabled ? 1 : 0, li).lastInsertRowid;
      (l.filters || []).forEach((f, i) =>
        insF.run(id, f.enabled ? 1 : 0, String(f.option).trim().slice(0, 80), String(f.subject).trim().slice(0, 300), String(f.body || '').trim().slice(0, 300), f.shows, String(f.linkHint || '').trim().slice(0, 100), i)
      );
    });
  });
  invalidate();
  res.json({ ok: true });
}));

router.get('/unmatched', wrap((req, res) => {
  const hourAgo = Date.now() - 3600000;
  const out = watcher
    .allMessages()
    .filter((m) => m.ts >= hourAgo && !isMatched(m))
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 50)
    .map((m) => ({ ts: m.ts, to: m.recipients.join(', '), subject: m.subject, snippet: m.text.replace(/\s+/g, ' ').slice(0, 240) }));
  res.json(out);
}));

/* ---------- mailbox ---------- */
router.get('/mailbox', wrap((req, res) => {
  const c = watcher.creds();
  res.json({
    user: c.user,
    hasPassword: !!c.pass,
    senderFilter: getSetting('sender_filter'),
    status: { ...watcher.status, cached: watcher.cache.size },
  });
}));

router.put('/mailbox', wrap((req, res) => {
  const user = String(req.body.user || '').trim();
  if (!EMAIL_OK.test(user)) throw new Error('Enter the Gmail address.');
  setSetting('gmail_user', user);
  const pw = String(req.body.password || '').replace(/\s+/g, '');
  if (pw) setSetting('gmail_pass_enc', auth.encrypt(pw));
  setSetting('sender_filter', String(req.body.senderFilter || '').trim().slice(0, 60));
  watcher.restart();
  res.json({ ok: true });
}));

router.post('/mailbox/test', (req, res) => {
  const user = String(req.body.user || '').trim() || watcher.creds().user;
  const pass = String(req.body.password || '').replace(/\s+/g, '') || watcher.creds().pass;
  if (!user || !pass) return res.status(400).json({ ok: false, error: 'Enter the Gmail address and app password first.' });
  testConnection(user, pass).then((r) => res.json(r));
});

/* ---------- settings ---------- */
router.get('/settings', wrap((req, res) => {
  res.json({
    brand: getSetting('brand'),
    windowMinutes: getInt('window_minutes'),
    refreshSeconds: getInt('refresh_seconds'),
    keepMinutes: getInt('keep_minutes'),
    expiringDays: getInt('expiring_days'),
    supportUrl: getSetting('support_url'),
    supportLabel: getSetting('support_label'),
    maxWindow: MAX_WINDOW,
  });
}));

router.put('/settings', wrap((req, res) => {
  const b = req.body;
  const windowMinutes = intIn(b.windowMinutes, 1, MAX_WINDOW, 'Email window (minutes)');
  const refreshSeconds = intIn(b.refreshSeconds, 2, 60, 'Refresh seconds');
  const keepMinutes = intIn(b.keepMinutes, 1, 240, 'Keep fetching (minutes)');
  const expiringDays = intIn(b.expiringDays, 1, 60, 'Expiring soon (days)');
  const supportUrl = String(b.supportUrl || '').trim();
  if (supportUrl && !/^https?:\/\//i.test(supportUrl)) throw new Error('Support link must start with https://');
  const brand = String(b.brand || '').trim().slice(0, 40) || 'Buddy Pro';
  const supportLabel = String(b.supportLabel || '').trim().slice(0, 40) || 'Support';
  setSetting('window_minutes', windowMinutes);
  setSetting('refresh_seconds', refreshSeconds);
  setSetting('keep_minutes', keepMinutes);
  setSetting('expiring_days', expiringDays);
  setSetting('support_url', supportUrl);
  setSetting('support_label', supportLabel);
  setSetting('brand', brand);
  res.json({ ok: true });
}));

router.post('/password/customer', wrap((req, res) => {
  const pw = String(req.body.password || '');
  if (pw.length < 8) throw new Error('Use at least 8 characters.');
  auth.setPassword('customer', pw);
  log('Customer password changed');
  res.json({ ok: true });
}));

router.post('/password/admin', wrap((req, res) => {
  const pw = String(req.body.password || '');
  if (pw.length < 8) throw new Error('Use at least 8 characters.');
  auth.setPassword('admin', pw);
  log('Admin password changed');
  auth.clear(res, 'admin');
  res.json({ ok: true, signedOut: true });
}));

/* ---------- logs ---------- */
router.get('/logs', wrap((req, res) => {
  res.json(db.prepare('SELECT ts, event, email, detail, ip FROM logs ORDER BY id DESC LIMIT 200').all());
}));

module.exports = router;

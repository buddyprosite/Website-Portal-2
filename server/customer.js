const express = require('express');
const crypto = require('crypto');
const { db, getSetting, getInt, log, DEFAULTS } = require('./db');
const auth = require('./auth');
const { watcher } = require('./mail');
const { computeResults } = require('./results');

const router = express.Router();
const watches = new Map();
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function rentalStatus(email) {
  const row = db.prepare('SELECT * FROM rentals WHERE email = ?').get(email);
  if (!row) return 'missing';
  if (row.paused) return 'paused';
  if (row.expires_at <= Date.now()) return 'expired';
  return 'active';
}

function snapshot(w) {
  const st = rentalStatus(w.email);
  if (st !== 'active') return { state: st };
  if (Date.now() >= w.expiresAt) return { state: 'ended' };
  const windowMinutes = getInt('window_minutes');
  const results = computeResults(watcher, w.email, windowMinutes);
  for (const r of results) {
    if (!w.logged.has(r.id)) {
      w.logged.add(r.id);
      log('Details shown', w.email, r.option, w.ip);
    }
  }
  return {
    state: 'live',
    results,
    now: Date.now(),
    expiresAt: w.expiresAt,
    refreshSeconds: getInt('refresh_seconds'),
    windowMinutes,
    mailOk: watcher.status.connected,
  };
}

function push(w) {
  if (!w.clients.size) return;
  const snap = snapshot(w);
  const data = `data: ${JSON.stringify(snap)}\n\n`;
  for (const res of w.clients) {
    res.write(data);
    if (snap.state !== 'live') res.end();
  }
}

watcher.on('message', (msg) => {
  for (const w of watches.values()) {
    if (msg.recipients.includes(w.email)) push(w);
  }
});

setInterval(() => {
  const now = Date.now();
  for (const [id, w] of watches) if (w.expiresAt + 60000 < now && !w.clients.size) watches.delete(id);
}, 60000).unref();

router.get('/public', (req, res) => {
  res.json({
    brand: getSetting('brand'),
       supportUrl: getSetting('support_url') || DEFAULTS.support_url,
    supportLabel: getSetting('support_label'),
    refreshSeconds: getInt('refresh_seconds'),
    windowMinutes: getInt('window_minutes'),
  });
});

router.post('/login', auth.loginHandler('customer'));
router.post('/logout', (req, res) => {
  auth.clear(res, 'customer');
  res.json({ ok: true });
});
router.get('/session', (req, res) => res.json({ ok: auth.isAuthed(req, 'customer') }));

const needLogin = auth.requireRole('customer');

router.post('/watch', needLogin, (req, res) => {
  const email = String((req.body || {}).email || '').trim().toLowerCase();
  if (!EMAIL_OK.test(email) || email.length > 200) return res.status(400).json({ error: 'Enter a valid email address.' });
  const st = rentalStatus(email);
  if (st === 'missing') return res.status(404).json({ state: 'missing', error: "We couldn't find an active rental for this email." });
  if (st === 'expired') return res.status(403).json({ state: 'expired', error: 'This rental has expired. Contact support to renew.' });
  if (st === 'paused') return res.status(403).json({ state: 'paused', error: 'This rental is paused. Contact support.' });

  let mine = 0;
  for (const w of watches.values()) if (w.ip === req.ip && Date.now() < w.expiresAt) mine++;
  if (mine >= 40) return res.status(429).json({ error: 'Too many active checks. Try again shortly.' });

  const id = crypto.randomBytes(16).toString('hex');
  const w = {
    id,
    email,
    ip: req.ip,
    expiresAt: Date.now() + getInt('keep_minutes') * 60000,
    clients: new Set(),
    logged: new Set(),
  };
  watches.set(id, w);
  res.json({ watch: id, ...snapshot(w) });
});

router.get('/results', needLogin, (req, res) => {
  const w = watches.get(String(req.query.watch || ''));
  if (!w) return res.status(410).json({ state: 'ended' });
  res.json(snapshot(w));
});

router.get('/stream', needLogin, (req, res) => {
  const w = watches.get(String(req.query.watch || ''));
  if (!w) return res.status(410).json({ state: 'ended' });
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  w.clients.add(res);
  const snap = snapshot(w);
  res.write(`data: ${JSON.stringify(snap)}\n\n`);
  if (snap.state !== 'live') return res.end();

  const hb = setInterval(() => res.write(': ping\n\n'), 20000);
  const endTimer = setTimeout(() => push(w), Math.max(0, w.expiresAt - Date.now()) + 50);
  req.on('close', () => {
    clearInterval(hb);
    clearTimeout(endTimer);
    w.clients.delete(res);
  });
});

module.exports = router;

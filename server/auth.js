const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { getSetting, setSetting, log } = require('./db');

function secret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  let s = getSetting('session_secret');
  if (!s) {
    s = crypto.randomBytes(32).toString('hex');
    setSetting('session_secret', s);
  }
  return s;
}

const b64 = (b) => Buffer.from(b).toString('base64url');

function sign(payload) {
  const body = b64(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  return body + '.' + sig;
}
function verify(token) {
  if (!token || typeof token !== 'string') return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expect = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const e = Buffer.from(expect);
  if (a.length !== e.length || !crypto.timingSafeEqual(a, e)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!p.exp || p.exp < Date.now()) return null;
    return p;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((c) => {
    const i = c.indexOf('=');
    if (i > 0) out[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim());
  });
  return out;
}

const ROLES = {
  customer: { cookie: 'bp_cs', pwKey: 'customer_pw_hash', verKey: 'customer_pw_ver', ttl: 7 * 86400000, event: 'Wrong access password' },
  admin: { cookie: 'bp_as', pwKey: 'admin_pw_hash', verKey: 'admin_pw_ver', ttl: 12 * 3600000, event: 'Wrong admin password' },
};

function ver(role) {
  return parseInt(getSetting(ROLES[role].verKey) || '1', 10);
}

function setPassword(role, plain) {
  setSetting(ROLES[role].pwKey, bcrypt.hashSync(plain, 11));
  setSetting(ROLES[role].verKey, String(ver(role) + 1));
}

function seedPasswords() {
  const seeds = [
    ['customer', process.env.ACCESS_PASSWORD, 'ACCESS_PASSWORD'],
    ['admin', process.env.ADMIN_PASSWORD, 'ADMIN_PASSWORD'],
  ];
  for (const [role, envPw, name] of seeds) {
    if (getSetting(ROLES[role].pwKey)) continue;
    let pw = envPw;
    if (!pw || pw.length < 8) {
      pw = crypto.randomBytes(9).toString('base64url');
      console.log(`[setup] ${name} not set (or shorter than 8 chars). Generated ${role} password: ${pw}`);
      console.log(`[setup] Change it in the admin panel, Settings tab. Set ${name} in your environment to choose your own.`);
    }
    setSetting(ROLES[role].pwKey, bcrypt.hashSync(pw, 11));
    setSetting(ROLES[role].verKey, '1');
  }
}

function checkPassword(role, plain) {
  const h = getSetting(ROLES[role].pwKey);
  return !!h && typeof plain === 'string' && plain.length > 0 && plain.length < 200 && bcrypt.compareSync(plain, h);
}

function issue(res, role) {
  const r = ROLES[role];
  const token = sign({ r: role, v: ver(role), exp: Date.now() + r.ttl });
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.append('Set-Cookie', `${r.cookie}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(r.ttl / 1000)}${secure}`);
}
function clear(res, role) {
  res.append('Set-Cookie', `${ROLES[role].cookie}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
}
function isAuthed(req, role) {
  const p = verify(parseCookies(req)[ROLES[role].cookie]);
  return !!p && p.r === role && p.v === ver(role);
}
function requireRole(role) {
  return (req, res, next) => (isAuthed(req, role) ? next() : res.status(401).json({ error: 'unauthorized' }));
}

const fails = new Map();
const MAX_FAILS = 6;
const WINDOW = 10 * 60000;
const LOCK = 15 * 60000;

function loginHandler(role) {
  return (req, res) => {
    const ip = req.ip;
    const k = role + ip;
    const cur = fails.get(k);
    if (cur && cur.lockUntil > Date.now()) {
      return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
    }
    if (checkPassword(role, (req.body || {}).password)) {
      fails.delete(k);
      issue(res, role);
      return res.json({ ok: true });
    }
    const f = cur || { n: 0, first: Date.now(), lockUntil: 0 };
    if (Date.now() - f.first > WINDOW) { f.n = 0; f.first = Date.now(); }
    f.n++;
    if (f.n >= MAX_FAILS) { f.lockUntil = Date.now() + LOCK; f.n = 0; }
    fails.set(k, f);
    log(ROLES[role].event, null, null, ip);
    res.status(401).json({ error: 'Wrong password.' });
  };
}
setInterval(() => {
  const now = Date.now();
  for (const [k, f] of fails) if (f.lockUntil < now && now - f.first > WINDOW) fails.delete(k);
}, 60000).unref();

function encrypt(plain) {
  const key = crypto.createHash('sha256').update('gmail:' + secret()).digest();
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}
function decrypt(blob) {
  if (!blob) return '';
  try {
    const [iv, tag, enc] = blob.split('.').map((x) => Buffer.from(x, 'base64'));
    const key = crypto.createHash('sha256').update('gmail:' + secret()).digest();
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
  } catch {
    return '';
  }
}

module.exports = { seedPasswords, setPassword, checkPassword, loginHandler, issue, clear, isAuthed, requireRole, encrypt, decrypt };

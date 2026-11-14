const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-'));
const CUST = 'customer-pass-1';
const ADMIN = 'admin-pass-1234';

let pass = 0;
let failn = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  ok   ' + name); } else { failn++; console.log('  FAIL ' + name); }
}

function jar() {
  let cookie = '';
  return async (p, opts = {}) => {
    const headers = { ...(opts.headers || {}) };
    if (cookie) headers.cookie = cookie;
    if (opts.json) { headers['content-type'] = 'application/json'; opts.body = JSON.stringify(opts.json); opts.method = opts.method || 'POST'; }
    const r = await fetch(BASE + p, { ...opts, headers });
    const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
    sc.forEach((c) => { const kv = c.split(';')[0]; if (kv.endsWith('=')) cookie = ''; else cookie = kv; });
    let body = null;
    try { body = await r.json(); } catch { /* not json */ }
    return { status: r.status, body };
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT, DATA_DIR: dir, DEV_MOCK: '1', ACCESS_PASSWORD: CUST, ADMIN_PASSWORD: ADMIN, SESSION_SECRET: 'test-secret' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  srv.stdout.on('data', (d) => process.stdout.write('  [srv] ' + d));
  srv.stderr.on('data', (d) => process.stdout.write('  [srv-err] ' + d));
  try {
    for (let i = 0; i < 40; i++) {
      try { const r = await fetch(BASE + '/health'); if (r.ok) break; } catch { /* wait */ }
      await sleep(150);
    }

    const anon = jar();
    const cust = jar();
    const admin = jar();

    console.log('auth');
    ok((await anon('/api/session')).body.ok === false, 'customer session starts logged out');
    ok((await anon('/api/watch', { json: { email: 'a@x.com' } })).status === 401, 'watch needs login');
    ok((await anon('/admin/api/rentals')).status === 401, 'admin api needs login');
    ok((await anon('/api/login', { json: { password: 'nope' } })).status === 401, 'wrong customer password rejected');
    ok((await cust('/api/login', { json: { password: CUST } })).body.ok, 'customer login works');
    ok((await cust('/admin/api/rentals')).status === 401, 'customer cookie cannot use admin api');
    ok((await admin('/admin/api/login', { json: { password: ADMIN } })).body.ok, 'admin login works');

    console.log('rentals');
    ok((await admin('/admin/api/rentals', { json: { email: 'test1@buddy.site', days: 30 } })).body.ok, 'add single rental');
    ok((await admin('/admin/api/rentals', { json: { email: 'test1@buddy.site', days: 30 } })).status === 400, 'duplicate rejected');
    const prev = await admin('/admin/api/rentals/bulk/preview', { json: { text: 'a@buddy.site\nb@buddy.site, 60\nbad-line\ntest1@buddy.site', days: 30 } });
    ok(prev.body.valid.length === 3 && prev.body.invalid.length === 1, 'bulk preview counts');
    ok(prev.body.valid.find((v) => v.email === 'b@buddy.site').days === 60, 'bulk per-line days');
    const bulk = await admin('/admin/api/rentals/bulk', { json: { text: 'a@buddy.site\nb@buddy.site, 60\nexp@buddy.site', days: 30, duplicates: 'skip' } });
    ok(bulk.body.added === 3, 'bulk add 3');
    let list = await admin('/admin/api/rentals');
    ok(list.body.counts.total === 4 && list.body.counts.active === 4, 'counters after bulk');
    const exp = list.body.rentals.find((r) => r.email === 'exp@buddy.site');
    await admin('/admin/api/rentals/action', { json: { ids: [exp.id], action: 'pause' } });
    list = await admin('/admin/api/rentals');
    ok(list.body.counts.paused === 1, 'pause works');

    console.log('customer watch');
    ok((await cust('/api/watch', { json: { email: 'nobody@buddy.site' } })).status === 404, 'unknown email 404');
    ok((await cust('/api/watch', { json: { email: 'exp@buddy.site' } })).status === 403, 'paused rental blocked');

    // two emails arrive before the customer taps Check
    const html = '<p>Reset</p><a href="https://www.netflix.com/password?g=abc&amp;lkid=1">Reset password</a><a href="https://www.netflix.com/help">Help</a>';
    await anon('/dev/inject', { json: { to: 'test1@buddy.site', subject: 'Complete your password reset request', text: 'Reset your password using the link.', html } });
    await anon('/dev/inject', { json: { to: 'test1@buddy.site', subject: 'Netflix: Your sign-in code', text: 'Enter this code to sign in\n\n4821\n\nNetflix 100 Winchester Circle 95032' } });
    await anon('/dev/inject', { json: { to: 'a@buddy.site', subject: 'Netflix: Your sign-in code', text: 'Enter this code to sign in\n\n9999' } });
    await anon('/dev/inject', { json: { to: 'test1@buddy.site', subject: 'Random promo', text: 'Watch more' } });
    await anon('/dev/inject', { json: { to: 'test1@buddy.site', subject: 'Netflix: Tu código de inicio de sesión', text: 'Ingresa este código para iniciar sesión\n\n7766' } });
    await anon('/dev/inject', { json: { to: 'test1@buddy.site', from: 'spam@evil.com', subject: 'Netflix: Your sign-in code', text: 'Enter this code to sign in\n\n0000' } });

    const w = await cust('/api/watch', { json: { email: 'TEST1@buddy.site ' } });
    ok(w.body.state === 'live', 'watch is live');
    const keys = w.body.results.map((r) => r.option);
    ok(w.body.results.length === 3, 'three cards: two sign-in codes and a reset link, newest first, got ' + w.body.results.length + ': ' + keys.join(', '));
    const code = w.body.results.find((r) => r.shows === 'code');
    ok(code && code.value === '7766', 'newest code wins and sender filter blocks spoof (got ' + (code && code.value) + ')');
    const link = w.body.results.find((r) => r.shows === 'link');
    ok(link && link.value === 'https://www.netflix.com/password?g=abc&lkid=1', 'reset link extracted (got ' + (link && link.value) + ')');
    ok(!w.body.results.some((r) => String(r.value).includes('9999')), "other customer's code not shown");

    console.log('live push');
    const c2 = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: CUST }) });
    const ck = c2.headers.getSetCookie()[0].split(';')[0];
    const w2 = await (await fetch(BASE + '/api/watch', { method: 'POST', headers: { 'content-type': 'application/json', cookie: ck }, body: JSON.stringify({ email: 'test1@buddy.site' }) })).json();
    const stream = await fetch(`${BASE}/api/stream?watch=${w2.watch}`, { headers: { cookie: ck } });
    const reader = stream.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    const t0 = Date.now();
    let gotNew = 0;
    const waitNew = (async () => {
      while (Date.now() - t0 < 5000) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value);
        const evs = buf.split('\n\n');
        buf = evs.pop();
        for (const ev of evs) {
          const line = ev.split('\n').find((l) => l.startsWith('data: '));
          if (!line) continue;
          const snap = JSON.parse(line.slice(6));
          if (snap.results && snap.results.some((r) => r.value === '5555')) { gotNew = Date.now() - tInject; return; }
        }
      }
    })();
    await sleep(300);
    const tInject = Date.now();
    await anon('/dev/inject', { json: { to: 'test1@buddy.site', subject: 'Netflix: Your sign-in code', text: 'Enter this code to sign in\n\n5555' } });
    await waitNew;
    ok(gotNew > 0 && gotNew < 1000, 'new email pushed to open page in ' + gotNew + 'ms');
    reader.cancel().catch(() => {});

    console.log('settings and logs');
    ok((await admin('/admin/api/settings', { method: 'PUT', json: { windowMinutes: 11, refreshSeconds: 5, keepMinutes: 10, expiringDays: 3 } })).status === 400, 'window above 10 minutes rejected');
    ok((await admin('/admin/api/settings', { method: 'PUT', json: { windowMinutes: 2, refreshSeconds: 7, keepMinutes: 1, expiringDays: 3 } })).body.ok, 'settings saved');
    const pubj = (await anon('/api/public')).body;
    ok(pubj.refreshSeconds === 7 && pubj.windowMinutes === 2, 'public settings reflect change');
    const logs = (await admin('/admin/api/logs')).body;
    ok(logs.some((l) => l.event === 'Wrong access password'), 'wrong password logged');
    ok(logs.some((l) => l.event === 'Details shown' && l.email === 'test1@buddy.site'), 'details shown logged');
    const langs = (await admin('/admin/api/languages')).body;
    ok(langs.length === 2 && langs[0].filters.length === 6, 'default languages seeded');
    const un = (await admin('/admin/api/unmatched')).body;
    ok(un.some((m) => m.subject === 'Random promo'), 'unmatched tool lists promo email');

    console.log('password change signs customers out');
    ok((await admin('/admin/api/password/customer', { json: { password: 'brand-new-pass' } })).body.ok, 'customer password changed');
    ok((await cust('/api/session')).body.ok === false, 'existing customer session signed out');

    console.log('brute force lockout');
    const bf = jar();
    let last = 0;
    for (let i = 0; i < 8; i++) last = (await bf('/api/login', { json: { password: 'x' + i } })).status;
    ok(last === 429, 'locked after repeated wrong passwords');
  } finally {
    srv.kill();
  }
  console.log(`\n${pass} passed, ${failn} failed`);
  process.exit(failn ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });

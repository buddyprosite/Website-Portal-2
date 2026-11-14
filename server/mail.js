const EventEmitter = require('events');
const tls = require('tls');
const dns = require('dns');
const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const { getSetting, log } = require('./db');
const { decrypt } = require('./auth');
const { normalize } = require('./filters');

const RETAIN_MS = 60 * 60000;
const POLL_MS = Math.min(30000, Math.max(1000, parseInt(process.env.MAIL_POLL_MS, 10) || 10000));
const EMAIL_RE = /[a-z0-9._%+\-']+@[a-z0-9.\-]+\.[a-z]{2,}/gi;
const HEADER_RE = /^(to|cc|delivered-to|x-original-to|x-forwarded-to|envelope-to|x-forwarded-for|x-gm-original-to|resent-to):(.*(?:\r?\n[ \t].*)*)/gim;

function htmlToText(html) {
  return String(html || '')
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d|\/table)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

function extractLinks(html, text) {
  const out = new Set();
  const dec = (s) => s.replace(/&amp;/g, '&').replace(/&#x3d;/gi, '=').replace(/&#61;/g, '=');
  const re = /href\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html || ''))) if (/^https?:\/\//i.test(m[1])) out.add(dec(m[1]));
  const re2 = /https?:\/\/[^\s<>"')\]]+/g;
  while ((m = re2.exec(text || ''))) out.add(dec(m[0]).replace(/[.,;]+$/, ''));
  return [...out].slice(0, 60);
}

function recipientsFromSource(source, ownAddress) {
  const idx = source.indexOf('\r\n\r\n');
  const head = source.toString('utf8', 0, idx > 0 ? idx : Math.min(source.length, 20000));
  const set = new Set();
  let m;
  HEADER_RE.lastIndex = 0;
  while ((m = HEADER_RE.exec(head))) {
    const found = m[2].match(EMAIL_RE) || [];
    found.forEach((a) => set.add(a.toLowerCase()));
  }
  if (ownAddress) set.delete(String(ownAddress).toLowerCase());
  return [...set];
}

class Watcher extends EventEmitter {
  constructor() {
    super();
    this.cache = new Map();
    this.seen = [];
    this.client = null;
    this.stopped = false;
    this.gen = 0;
    this.lastUid = 0;
    this.chain = Promise.resolve();
    this.loopRunning = false;
    this.paused = false;
    this.wake = null;
    this.lastLoggedErr = '';
    this.lastLoggedAt = 0;
    this.status = { connected: false, lastError: '', lastMessageAt: 0, connectedAt: 0 };
    setInterval(() => this.prune(), 60000).unref();
  }

  creds() {
    const user = getSetting('gmail_user') || process.env.GMAIL_USER || '';
    const pass = decrypt(getSetting('gmail_pass_enc')) || process.env.GMAIL_APP_PASSWORD || '';
    return { user, pass };
  }

  setErr(msg) {
    this.status.lastError = msg;
    const now = Date.now();
    if (msg !== this.lastLoggedErr || now - this.lastLoggedAt > 10 * 60000) {
      log('Mailbox error', null, String(msg).slice(0, 300));
      this.lastLoggedErr = msg;
      this.lastLoggedAt = now;
    }
  }

  start() {
    if (this.loopRunning) return;
    this.loopRunning = true;
    this.loop();
  }

  stop() {
    this.stopped = true;
    this.restart();
  }

  restart() {
    this.gen++;
    this.status.connected = false;
    this.cache.clear();
    this.lastUid = 0;
    if (this.client) {
      try { this.client.close(); } catch { /* ignore */ }
    }
    if (this.wake) this.wake();
  }

  wait(ms) {
    return new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      this.wake = () => { clearTimeout(t); resolve(); };
    });
  }

  pause() {
    this.paused = true;
    if (this.client) {
      try { this.client.close(); } catch { /* ignore */ }
    }
  }

  resume() {
    this.paused = false;
    if (this.wake) this.wake();
  }

  async loop() {
    let backoff = 5000;
    while (!this.stopped) {
      if (this.paused) {
        await this.wait(1000);
        continue;
      }
      const { user, pass } = this.creds();
      if (!user || !pass) {
        this.status.lastError = 'Mailbox not configured';
        await this.wait(5000);
        continue;
      }
      try {
        await this.session(user, pass);
        backoff = 5000;
      } catch (e) {
        this.setErr(e && e.message ? e.message : String(e));
      }
      this.status.connected = false;
      if (this.stopped) break;
      await this.wait(this.paused ? 1000 : backoff);
      if (!this.paused) backoff = Math.min(backoff * 2, 5 * 60000);
    }
  }

  async session(user, pass) {
    const { logger, trail } = makeTrail();
    const client = new ImapFlow({
      host: await gmailHost(),
      servername: 'imap.gmail.com',
      port: 993,
      secure: true,
      auth: { user, pass },
      logger,
      disableCompression: true,
      disableAutoEnable: true,
      autoIdleDelay: 1000,
      maxIdleTime: 4 * 60000,
    });
    const myGen = this.gen;
    const tail = () => trail.slice(-8).join(' > ') || 'none';
    client.on('error', (e) => this.setErr(`${e && e.message ? e.message : String(e)}. Last steps: ${tail()}`));
    this.client = client;
    let t;
    try {
      await Promise.race([
        client.connect(),
        new Promise((_, rej) => {
          t = setTimeout(() => rej(new Error(`Gmail did not finish the handshake in 30s. Last steps: ${trail.slice(-6).join(' > ') || 'none'}`)), 30000);
        }),
      ]);
    } catch (e) {
      try { client.close(); } catch { /* ignore */ }
      this.client = null;
      throw e;
    } finally {
      clearTimeout(t);
    }
    const lock = await client.getMailboxLock('INBOX');
    let poke;
    try {
      this.own = user;
      await this.backfill(client);
      this.status.connected = true;
      this.status.lastError = '';
      this.status.connectedAt = Date.now();
      const closed = new Promise((res) => client.once('close', res));
      client.on('exists', () => this.queueFetch(client));
      poke = setInterval(() => this.queueFetch(client), POLL_MS);
      await closed;
      if (this.gen === myGen && !this.paused && !this.stopped) {
        throw new Error(`Gmail closed the connection after ${Math.round((Date.now() - this.status.connectedAt) / 1000)}s. Last steps: ${tail()}`);
      }
    } finally {
      if (poke) clearInterval(poke);
      try { lock.release(); } catch { /* ignore */ }
      this.client = null;
    }
  }

  queueFetch(client) {
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    this.chain = this.chain
      .then(() => this.fetchNew(client))
      .catch((e) => this.setErr(e && e.message ? e.message : String(e)))
      .then(() => {
        this.busy = false;
        if (this.again) {
          this.again = false;
          this.queueFetch(client);
        }
      });
  }

  async fetchNew(client) {
    if (!client.usable) return;
    const uids = [];
    for await (const m of client.fetch(`${this.lastUid + 1}:*`, { uid: true }, { uid: true })) {
      if (m.uid > this.lastUid) uids.push(m.uid);
    }
    if (!uids.length) return;
    await this.fetchAndIngest(client, uids);
  }

  async fetchAndIngest(client, uids) {
    const batch = [];
    for await (const m of client.fetch(uids.join(','), { uid: true, internalDate: true, source: true }, { uid: true })) {
      batch.push({ uid: m.uid, date: m.internalDate, source: m.source });
    }
    batch.sort((a, b) => a.uid - b.uid);
    for (const b of batch) {
      this.lastUid = Math.max(this.lastUid, b.uid);
      try {
        await this.ingestSource(b);
      } catch (e) {
        this.setErr('Could not read an email: ' + e.message);
      }
    }
  }

  async backfill(client) {
    const since = new Date(Date.now() - 86400000);
    let uids = (await client.search({ since }, { uid: true })) || [];
    uids.sort((a, b) => a - b);
    uids = uids.slice(-400);
    const top = client.mailbox && client.mailbox.uidNext ? client.mailbox.uidNext - 1 : 0;
    this.lastUid = Math.max(top, uids.length ? uids[uids.length - 1] : 0);
    if (!uids.length) return;
    const recent = [];
    for await (const m of client.fetch(uids.join(','), { uid: true, internalDate: true }, { uid: true })) {
      if (m.internalDate && m.internalDate.getTime() >= Date.now() - RETAIN_MS) recent.push(m.uid);
    }
    if (recent.length) await this.fetchAndIngest(client, recent);
  }

  async ingestSource({ uid, date, source }) {
    const parsed = await simpleParser(source);
    const recipients = recipientsFromSource(source, this.own);
    const ts = date ? date.getTime() : Date.now();
    const msg = this.ingestParsed({ uid, ts, parsed, recipients });
    const lag = Date.now() - ts;
    if (msg && lag < 5 * 60000) {
      const sent = parsed.date ? Math.round((ts - parsed.date.getTime()) / 100) / 10 : null;
      log('Email read', recipients[0] || '', `Gmail to portal ${Math.round(lag / 100) / 10}s` + (sent !== null ? `, sender to Gmail ${sent}s` : '') + ` | ${msg.subject.slice(0, 60)}`);
    }
    return msg;
  }

  ingestParsed({ uid, ts, parsed, recipients }) {
    const from = (parsed.from && parsed.from.value ? parsed.from.value.map((v) => v.address).join(' ') : '').toLowerCase();
    const sf = String(getSetting('sender_filter') || '').toLowerCase().trim();
    const kept = !(sf && !from.includes(sf));
    this.seen.push({ ts, from, to: recipients, subject: String(parsed.subject || ''), kept });
    if (this.seen.length > 60) this.seen.shift();
    if (!kept) return null;
    const htmlText = htmlToText(parsed.html || '');
    const text = (parsed.text || htmlText || '').slice(0, 20000);
    const msg = {
      uid,
      ts,
      from,
      recipients,
      subject: String(parsed.subject || ''),
      subjectN: normalize(parsed.subject || ''),
      bodyN: normalize((parsed.text || '') + ' ' + htmlText).slice(0, 40000),
      text,
      htmlText: htmlText.slice(0, 20000),
      links: extractLinks(parsed.html || '', parsed.text || ''),
    };
    this.cache.set(uid, msg);
    this.status.lastMessageAt = Date.now();
    this.prune();
    this.emit('message', msg);
    return msg;
  }

  prune() {
    const cut = Date.now() - RETAIN_MS;
    for (const [k, m] of this.cache) if (m.ts < cut) this.cache.delete(k);
  }

  messagesFor(email) {
    const out = [];
    for (const m of this.cache.values()) if (m.recipients.includes(email)) out.push(m);
    return out;
  }

  allMessages() {
    return [...this.cache.values()];
  }

  injectTest({ to, subject, text, html, from, ts }) {
    const uid = 1000000 + this.cache.size + Math.floor(Math.random() * 100000);
    return this.ingestParsed({
      uid,
      ts: ts || Date.now(),
      parsed: { from: { value: [{ address: from || 'info@account.netflix.com' }] }, subject, text, html },
      recipients: [String(to).toLowerCase()],
    });
  }
}

async function gmailHost() {
  try {
    const ips = await dns.promises.resolve4('imap.gmail.com');
    if (ips && ips.length) return ips[Math.floor(Math.random() * ips.length)];
  } catch { /* fall back to the name */ }
  return 'imap.gmail.com';
}

function probe(family) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let done = false;
    const fin = (msg) => { if (!done) { done = true; resolve(msg); } };
    const s = tls.connect({ host: 'imap.gmail.com', port: 993, family, servername: 'imap.gmail.com', timeout: 8000 }, () => {
      s.once('data', () => { fin(`IPv${family} ok (${Date.now() - t0}ms)`); s.destroy(); });
      setTimeout(() => { fin(`IPv${family} connected but Gmail sent no greeting`); s.destroy(); }, 5000);
    });
    s.on('timeout', () => { fin(`IPv${family} timed out`); s.destroy(); });
    s.on('error', (e) => fin(`IPv${family} error ${e.code || e.message}`));
  });
}

async function networkCheck() {
  const [a, b] = await Promise.all([probe(4), probe(6)]);
  return `Network check: ${a}; ${b}.`;
}

function makeTrail() {
  const trail = [];
  const note = (o) => {
    const s = `${o.msg || ''}${o.cmd ? ' ' + o.cmd : ''}`.trim();
    if (s && trail[trail.length - 1] !== s) {
      trail.push(s);
      if (trail.length > 30) trail.shift();
    }
  };
  return { trail, logger: { debug: note, info: note, warn: note, error: note } };
}

const watcher = new Watcher();

async function testConnection(user, pass) {
  const saved = watcher.creds();
  if (watcher.status.connected && user === saved.user && pass === saved.pass) {
    return { ok: true, note: 'Already connected.' };
  }
  watcher.pause();
  await new Promise((r) => setTimeout(r, 1500));
  try {
    const r = await testConnectionInner(user, pass);
    if (!r.ok) r.error = `${r.error}. ${await networkCheck()}`;
    return r;
  } finally {
    watcher.resume();
  }
}

async function testConnectionInner(user, pass) {
  const { trail, logger } = makeTrail();
  const host = await gmailHost();
  const client = new ImapFlow({ host, servername: 'imap.gmail.com', port: 993, secure: true, auth: { user, pass }, logger, disableCompression: true, disableAutoEnable: true });
  client.on('error', () => {});
  let timer;
  let stage = 'connecting and signing in';
  try {
    await Promise.race([
      (async () => {
        await client.connect();
        stage = 'opening the inbox';
        const lock = await client.getMailboxLock('INBOX');
        lock.release();
      })(),
      new Promise((_, rej) => {
        timer = setTimeout(() => rej(new Error(`Timed out after 20s while ${stage} (host ${host}). Last steps: ${trail.slice(-6).join(' > ') || 'none'}`)), 20000);
      }),
    ]);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e && e.responseText ? e.responseText : e.message || String(e) };
  } finally {
    clearTimeout(timer);
    try { client.close(); } catch { /* ignore */ }
  }
}

module.exports = { watcher, testConnection };

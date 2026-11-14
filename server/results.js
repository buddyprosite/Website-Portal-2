const { db } = require('./db');
const { normalize, matches, extractCode, extractLink } = require('./filters');

const MAX_PER_TYPE = 5;
let compiled = null;

function invalidate() {
  compiled = null;
}

function load() {
  if (compiled) return compiled;
  const rows = db
    .prepare(
      `SELECT f.id, f.option, f.subject, f.body, f.shows, f.link_hint
       FROM filters f JOIN languages l ON l.id = f.language_id
       WHERE f.enabled = 1 AND l.enabled = 1
       ORDER BY l.position, l.id, f.position, f.id`
    )
    .all();
  compiled = rows
    .map((r) => ({
      id: r.id,
      option: r.option,
      key: normalize(r.option),
      subjectN: normalize(r.subject),
      bodyN: normalize(r.body),
      shows: r.shows,
      hint: r.link_hint,
    }))
    .filter((f) => f.subjectN);
  return compiled;
}

function isMatched(msg) {
  return load().some((f) => matches(msg, f));
}

function computeResults(watcher, email, windowMin) {
  const windowMs = windowMin * 60000;
  const cutoff = Date.now() - windowMs;
  const filters = load();
  const msgs = watcher
    .messagesFor(email)
    .filter((m) => m.ts >= cutoff)
    .sort((a, b) => b.ts - a.ts);
   const out = [];
  const count = new Map();
  for (const m of msgs) {
    const f = filters.find((x) => matches(m, x));
    if (!f) continue;
    if ((count.get(f.key) || 0) >= MAX_PER_TYPE) continue;
    let value = null;
    if (f.shows === 'code') value = extractCode(m) || extractCode({ text: m.htmlText });
    else value = extractLink(m, f.hint);
    if (!value) continue;
    count.set(f.key, (count.get(f.key) || 0) + 1);
    out.push({
      id: m.uid + ':' + f.key,
      key: f.key,
      option: f.option,
      shows: f.shows,
      value,
      ts: m.ts,
      expiresAt: m.ts + windowMs,
    });
  }
  return out.sort((a, b) => b.ts - a.ts);
}

module.exports = { computeResults, isMatched, invalidate };

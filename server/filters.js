function normalize(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matches(msg, f) {
  if (!msg.subjectN.includes(f.subjectN)) return false;
  if (f.bodyN && !msg.bodyN.includes(f.bodyN)) return false;
  return true;
}

function extractCode(msg) {
  const text = String(msg.text || '').replace(/https?:\/\/\S+/g, ' ');
  const alone = text.match(/^[ \t]*(\d{4,8})[ \t]*$/m);
  if (alone) return alone[1];
  const all = text.match(/\b\d{4,8}\b/g) || [];
  const noYear = all.find((n) => !(n.length === 4 && +n >= 1990 && +n <= 2039));
  return noYear || all[0] || null;
}

const BAD_PATH = /unsubscribe|notification|privacy|\/help|terms|contact|legal|cookie|support|preferences|\.(png|jpe?g|gif|svg)(\?|$)/i;
const GOOD_WORDS = ['password', 'reset', 'verify', 'confirm', 'travel', 'household', 'update', 'approve', 'accept', 'signin', 'login', 'code'];

function extractLink(msg, hint) {
  const links = msg.links || [];
  const h = String(hint || '').trim().toLowerCase();
  if (h) return links.find((l) => l.toLowerCase().includes(h)) || null;
  const cands = links.filter((l) => /^https?:\/\/([^/]*\.)?(netflix\.com|nflx\.com)\//i.test(l) && !BAD_PATH.test(l));
  if (!cands.length) return null;
  let best = cands[0];
  let bestScore = -1;
  for (const l of cands) {
    const lower = l.toLowerCase();
    const score = GOOD_WORDS.reduce((n, w) => n + (lower.includes(w) ? 1 : 0), 0);
    if (score > bestScore) { best = l; bestScore = score; }
  }
  return best;
}

module.exports = { normalize, matches, extractCode, extractLink };

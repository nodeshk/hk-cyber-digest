import { createHash } from 'crypto';

export function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

export function safeHttpUrl(value = '') {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

const TRACKING_PARAMS = /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|ref$|oc$)/i;

/** Normalise a link so the same article is recognised regardless of tracking params etc. */
export function canonicalLink(value = '') {
  const safe = safeHttpUrl(String(value).trim());
  if (!safe) return '';
  const url = new URL(safe);
  url.hash = '';
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, '');
  url.protocol = 'https:';
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAMS.test(key)) url.searchParams.delete(key);
  }
  if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.slice(0, -1);
  }
  url.searchParams.sort();
  return url.href;
}

export function makeId(link, title = '') {
  return createHash('sha1').update(canonicalLink(link) || title).digest('hex').slice(0, 12);
}

/** Clean publisher/source names by stripping zero-width chars and leading dashes/spaces. */
export function cleanSource(value = '') {
  return String(value)
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[-–—\s]+/, '')
    .trim();
}

/** Strip invisible chars and the " - Publisher" suffix Google News appends to titles. */
export function cleanTitle(title = '', publisher = '') {
  let t = String(title)
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const rawPub = String(publisher).replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  const cleanPub = cleanSource(publisher);
  for (const pub of [rawPub, cleanPub]) {
    if (!pub) continue;
    const suffix = ` - ${pub}`;
    if (t.endsWith(suffix)) {
      t = t.slice(0, -suffix.length).trim();
      break;
    }
  }
  return t;
}

const HAN = /[\u3400-\u9fff\uf900-\ufaff]/;

/**
 * Tokenise for similarity: English words (>= 3 chars, minus stop-words) plus
 * overlapping bigrams of CJK characters (Chinese titles have no spaces).
 * Generic breach vocabulary is ignored so that distinctive tokens (organisation
 * names, counts) decide whether two headlines describe the same story.
 */
const STOP = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'after', 'over', 'into', 'amid', 'says', 'said', 'news', 'its', 'has', 'have', 'are', 'was', 'were', 'more', 'than', 'about', 'latest', 'new',
  'hong', 'kong', 'data', 'breach', 'breaches', 'leak', 'leaked', 'hack', 'hacked', 'hackers', 'hacker', 'cyber', 'attack', 'attacks', 'cyberattack', 'cyberattacks', 'personal', 'information', 'security', 'incident', 'privacy', 'exposes', 'exposed'
]);
const STOP_BIGRAMS = new Set([
  '香港', '本港', '資料', '料外', '外洩', '外泄', '個人', '人資', '黑客', '客入', '入侵', '私隱', '隱公', '公署', '隱專', '專員', '網絡', '絡攻', '攻擊', '網攻', '數據', '據外',
  '遭黑', '被黑', '事故', '洩露', '洩漏', '泄露', '泄漏', '保安', '資訊', '訊保', '安事', '暗網', '勒索', '索軟', '軟件', '涉及', '影響'
]);
export function tokens(text = '') {
  const lower = String(text).replace(/(?<=\d),(?=\d)/g, '').toLowerCase();
  const out = new Set();
  for (const w of lower.match(/[a-z0-9][a-z0-9'-]*/g) || []) {
    if (w.length >= 3 && !STOP.has(w)) out.add(w);
  }
  for (const run of lower.match(/[\u3400-\u9fff\uf900-\ufaff]+/g) || []) {
    if (run.length === 1) out.add(run);
    for (let i = 0; i < run.length - 1; i++) {
      const bigram = run.slice(i, i + 2);
      if (!STOP_BIGRAMS.has(bigram)) out.add(bigram);
    }
  }
  return out;
}

/** Overlap coefficient between two titles (0..1). */
export function similarity(a, b) {
  const ta = a instanceof Set ? a : tokens(a);
  const tb = b instanceof Set ? b : tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / Math.min(ta.size, tb.size);
}

export function hasHan(text = '') {
  return HAN.test(text);
}

/**
 * Keyword matcher: English terms match on word boundaries (so "leak" doesn't
 * match "leaked" unless listed, and "hack" doesn't match "shack"); Chinese
 * terms match as substrings.
 */
export function compileTerms(terms) {
  const en = terms.filter(t => !hasHan(t));
  const zh = terms.filter(t => hasHan(t));
  const escaped = en.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s-]+'));
  const re = escaped.length ? new RegExp(`(?<![a-z0-9])(?:${escaped.join('|')})(?![a-z0-9])`, 'i') : null;
  return text => {
    const s = String(text || '');
    return (re ? re.test(s) : false) || zh.some(t => s.includes(t));
  };
}

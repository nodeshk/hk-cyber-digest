import {
  affectedCount,
  breachType,
  canonicalOrg,
  classify,
  compromisedData,
  organisation,
  sector,
  severity,
  stripFalseFriends
} from './classify.js';
import { canonicalLink, cleanSource, cleanTitle, makeId, safeHttpUrl, similarity, tokens } from './text.js';

export const DAY_MS = 24 * 60 * 60 * 1000;
const DUP_THRESHOLD = 0.55;
const DUP_WINDOW_DAYS = 5;
const SUMMARY_MAX = 300;

const OFFICIAL_HOSTS = /^(?:www\.)?(?:info\.gov\.hk|hkma\.gov\.hk|sfc\.hk|govcert\.gov\.hk|hkcert\.org|pcpd\.org\.hk|ia\.org\.hk)$/i;
const AGGREGATOR_HOSTS = /^news\.google\.com$/i;

/** Lower is more authoritative: 1 official HK govt/regulator, 2 direct publisher, 3 aggregator. */
export function sourceRank(link = '') {
  const safe = safeHttpUrl(link);
  if (!safe) return 3;
  try {
    const host = new URL(safe).hostname;
    if (OFFICIAL_HOSTS.test(host)) return 1;
    if (AGGREGATOR_HOSTS.test(host)) return 3;
    return 2;
  } catch {
    return 3;
  }
}

export function isOfficialLink(link = '') {
  return sourceRank(link) === 1;
}

/** Fields derived by heuristics; recomputed every run so classifier fixes apply retroactively. */
const DERIVED = ['type', 'organisation', 'sectorCategory', 'industrySubCategory', 'breachType', 'compromisedData', 'estimatedAffectedCount', 'severity'];

/** Stable key order keeps incidents.json diffs readable. */
const FIELD_ORDER = ['id', 'publishedAt', 'firstSeenAt', 'title', 'link', 'source', 'summary', 'status', 'citedByHKCERT', ...DERIVED, 'relatedLinks', 'hidden', 'manual'];

function ordered(item) {
  const out = {};
  for (const key of FIELD_ORDER) if (item[key] !== undefined && item[key] !== null && item[key] !== '') out[key] = item[key];
  for (const key of Object.keys(item)) if (!(key in out) && item[key] !== undefined && item[key] !== null && item[key] !== '') out[key] = item[key];
  return out;
}

function toIso(value) {
  const t = value ? Date.parse(value) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : '';
}

function cleanSummary(snippet = '', title = '', publisher = '') {
  let s = String(snippet).replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  // Google News snippets are just "<title> <publisher>" — drop them.
  const cleanPub = cleanSource(publisher);
  let bare = s;
  if (publisher) bare = bare.replace(publisher, '');
  if (cleanPub) bare = bare.replace(cleanPub, '');
  bare = bare.trim();
  const compact = str => str.toLowerCase().replace(/\s+/g, '');
  if (!bare || compact(bare) === compact(title) || bare.startsWith(title) || similarity(bare, title) >= 0.9) return '';
  return s.length > SUMMARY_MAX ? `${s.slice(0, SUMMARY_MAX).replace(/\s+\S*$/, '')}…` : s;
}

/**
 * Convert a raw rss-parser item into an archive candidate, or explain why not.
 * Returns { item } or { skip: reason }.
 */
export function normaliseFeedItem(raw, feed, { now = Date.now(), lookbackDays = 7 } = {}) {
  const publishedAt = toIso(raw.isoDate || raw.pubDate);
  if (!publishedAt) return { skip: 'undated' };
  const ts = Date.parse(publishedAt);
  if (ts < now - lookbackDays * DAY_MS) return { skip: 'old' };

  const rawPublisher = typeof raw.source === 'string' ? raw.source : (raw.source?._ || '');
  const publisher = cleanSource(rawPublisher);
  const title = cleanTitle(raw.title, feed.aggregator ? rawPublisher : '');
  const link = safeHttpUrl(raw.link || '');
  if (!title || !link) return { skip: 'incomplete' };

  return {
    item: {
      id: makeId(link, title),
      publishedAt,
      title,
      link,
      source: (feed.aggregator && publisher) || feed.name,
      summary: cleanSummary(raw.contentSnippet || raw.summary || '', title, rawPublisher)
    }
  };
}

/** Upgrade items written by the original script (locale `date`, `criticality`, ...). */
export function migrateLegacy(item, now = new Date().toISOString()) {
  const out = { ...item };
  if (!out.publishedAt) out.publishedAt = toIso(out.date) || now;
  if (!out.firstSeenAt) out.firstSeenAt = out.publishedAt;
  if (!out.id) out.id = makeId(out.link, out.title);
  if (out.criticality && !out.severity) out.severity = out.criticality;
  delete out.date;
  delete out.criticality;
  delete out.within90Days;
  return out;
}

function getMeta(item, cache) {
  if (cache?.has(item)) return cache.get(item);
  const classified = classify(item);
  const type = item.manual ? (item.type || classified.type) : classified.type;
  const org = item.manual ? (item.organisation || classified.organisation) : classified.organisation;
  const canonOrg = org && !org.includes(',') ? canonicalOrg(org) : '';
  const meta = { type, canonOrg, titleTokens: tokens(item.title) };
  if (cache) cache.set(item, meta);
  return meta;
}

/**
 * Find an archive item describing the same story: same canonical link, same
 * affected single organisation within a few days, or similar title (same type).
 */
export function findDuplicate(candidate, items, cache = null) {
  const link = canonicalLink(candidate.link);
  const ts = Date.parse(candidate.publishedAt);
  for (const item of items) {
    if (item.id === candidate.id || (link && canonicalLink(item.link) === link)) return item;
    if ((item.relatedLinks || []).some(r => canonicalLink(r.link) === link)) return item;
  }
  const candMeta = getMeta(candidate, cache);
  for (const item of items) {
    if (Math.abs(Date.parse(item.publishedAt) - ts) > DUP_WINDOW_DAYS * DAY_MS) continue;
    const itemMeta = getMeta(item, cache);
    if (
      candMeta.type === 'Incident' &&
      itemMeta.type === 'Incident' &&
      candMeta.canonOrg &&
      itemMeta.canonOrg &&
      candMeta.canonOrg === itemMeta.canonOrg
    ) {
      return item;
    }
    if (candMeta.type === itemMeta.type && candMeta.titleTokens.size >= 3) {
      if (itemMeta.titleTokens.size >= 3 && similarity(candMeta.titleTokens, itemMeta.titleTokens) >= DUP_THRESHOLD) return item;
    }
  }
  return null;
}

/** True when the title matches an HKCERT / GovCERT item from roughly the same period. */
export function isCitedByHKCERT(item, certItems) {
  const ts = Date.parse(item.publishedAt);
  const t = tokens(item.title);
  if (t.size < 2) return false;
  return certItems.some(c => {
    const ct = Date.parse(c.publishedAt);
    if (ct < ts - 2 * DAY_MS || ct > ts + 14 * DAY_MS) return false;
    const cTokens = tokens(c.title);
    return cTokens.size >= 2 && similarity(t, cTokens) >= 0.5;
  });
}

/**
 * Merge new candidates into the archive, promoting direct/official primary links
 * over aggregator redirects while keeping IDs and firstSeenAt stable.
 */
export function mergeCandidates(archive, candidates, { nowIso = new Date().toISOString() } = {}) {
  const items = archive.map(i => ({
    ...migrateLegacy(i, nowIso),
    ...(i.relatedLinks ? { relatedLinks: [...i.relatedLinks] } : {})
  }));
  const cache = new WeakMap();
  const added = [];
  for (const cand of candidates) {
    const dup = findDuplicate(cand, items, cache);
    if (dup) {
      if (Date.parse(cand.publishedAt) < Date.parse(dup.publishedAt)) {
        dup.publishedAt = cand.publishedAt;
      }
      const candCanon = canonicalLink(cand.link);
      const dupCanon = canonicalLink(dup.link);
      if (candCanon !== dupCanon) {
        dup.relatedLinks = dup.relatedLinks || [];
        if (sourceRank(cand.link) < sourceRank(dup.link)) {
          dup.relatedLinks = dup.relatedLinks.filter(r => canonicalLink(r.link) !== candCanon);
          if (!dup.relatedLinks.some(r => canonicalLink(r.link) === dupCanon)) {
            dup.relatedLinks.push({ source: dup.source, title: dup.title, link: dup.link });
          }
          dup.title = cand.title;
          dup.link = cand.link;
          dup.source = cand.source;
          if (cand.summary || dup.summary) dup.summary = cand.summary || dup.summary;
          cache.delete(dup);
        } else if (!dup.relatedLinks.some(r => canonicalLink(r.link) === candCanon)) {
          dup.relatedLinks.push({ source: cand.source, title: cand.title, link: cand.link });
        }
      }
      continue;
    }
    const item = {
      ...cand,
      firstSeenAt: nowIso,
      status: isOfficialLink(cand.link) ? 'Official' : 'Unverified'
    };
    items.push(item);
    added.push(item);
  }
  return { items, added };
}

function splitCsv(val = '') {
  return String(val).split(',').map(s => s.trim()).filter(Boolean);
}

/** Enrich missing/partial impact fields from related reports covering the same incident. */
function enrichWithRelated(item, base) {
  if (base.type !== 'Incident' || !(item.relatedLinks || []).length) return base;
  const relatedTitles = item.relatedLinks.map(r => r.title || '').filter(Boolean);
  if (!relatedTitles.length) return base;

  const relatedText = relatedTitles.join('. ');
  const relatedClean = stripFalseFriends(relatedText);
  const combinedClean = stripFalseFriends(`${item.title}. ${item.summary || ''}. ${relatedText}`);

  const org = base.organisation || relatedTitles.map(t => organisation(t)).find(Boolean) || '';
  const relCount = affectedCount(relatedClean);
  const countVals = [base.estimatedAffectedCount, relCount].filter(n => n !== null);
  const estimatedAffectedCount = countVals.length ? Math.max(...countVals) : null;

  const data = [...new Set([...splitCsv(base.compromisedData), ...splitCsv(compromisedData(relatedClean))])].join(', ');
  const bt = [...new Set([...splitCsv(base.breachType), ...splitCsv(breachType(relatedClean))])].slice(0, 2).join(', ');
  const sec = base.sectorCategory
    ? { sectorCategory: base.sectorCategory, industrySubCategory: base.industrySubCategory }
    : sector(relatedClean, { org });

  return {
    ...base,
    organisation: org,
    sectorCategory: sec.sectorCategory,
    industrySubCategory: sec.industrySubCategory,
    breachType: bt,
    compromisedData: data,
    estimatedAffectedCount,
    severity: severity({
      type: base.type,
      text: combinedClean,
      count: estimatedAffectedCount,
      sectorCategory: sec.sectorCategory,
      compromisedData: data
    })
  };
}

/**
 * Recompute derived fields (with cross-report enrichment), apply manual overrides/additions, sort newest first.
 * overrides = { overrides: { [id]: {...fields, hidden?} }, additions: [ {...item} ] }
 */
export function finalise(items, overrides = {}, { certItems = [] } = {}) {
  const additions = (overrides.additions || [])
    .filter(add => add.title && toIso(add.publishedAt))
    .map(add => migrateLegacy({ status: 'Verified', ...add, publishedAt: toIso(add.publishedAt), manual: true }));
  const additionIds = new Set(additions.map(a => a.id));

  const byId = new Map();
  for (const raw of items) {
    // A manual entry that was deleted from overrides.json disappears from the archive too.
    if (raw.manual && !additionIds.has(raw.id)) continue;
    const item = migrateLegacy(raw);
    // Override-only fields are re-applied below, so removing an override reverts it.
    delete item.hidden;
    if (!item.manual) item.status = isOfficialLink(item.link) ? 'Official' : 'Unverified';
    Object.assign(item, enrichWithRelated(item, classify(item)));
    if (item.citedByHKCERT !== 'Yes' && isCitedByHKCERT(item, certItems)) item.citedByHKCERT = 'Yes';
    byId.set(item.id, item);
  }
  for (const item of additions) {
    const existing = byId.get(item.id);
    const merged = { ...item, relatedLinks: item.relatedLinks || existing?.relatedLinks };
    byId.set(item.id, { ...enrichWithRelated(merged, classify(merged)), ...merged });
  }
  for (const [id, fields] of Object.entries(overrides.overrides || {})) {
    if (byId.has(id)) {
      const { id: _ignored, ...safeFields } = fields || {};
      Object.assign(byId.get(id), safeFields);
    }
  }
  return [...byId.values()]
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || a.id.localeCompare(b.id))
    .map(ordered);
}

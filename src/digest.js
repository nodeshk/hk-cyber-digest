import fs from 'fs';
import http from 'http';
import https from 'https';
import path from 'path';
import { pathToFileURL } from 'url';
import Parser from 'rss-parser';
import { getFeeds } from './feeds.js';
import { isRelevant } from './classify.js';
import { finalise, mergeCandidates, normaliseFeedItem, sourceRank } from './archive.js';
import { sendDigestEmail } from './email.js';

const ARCHIVE_PATH = 'docs/incidents.json';
const STATUS_PATH = 'docs/status.json'; // generated each run, git-ignored, deployed with Pages
const OVERRIDES_PATH = 'data/overrides.json';
const rawLookback = Number(process.env.LOOKBACK_DAYS);
const LOOKBACK_DAYS = Number.isFinite(rawLookback) && rawLookback > 0 ? rawLookback : 7;
const inActions = Boolean(process.env.GITHUB_ACTIONS);

const parser = new Parser({
  timeout: 20000,
  headers: {
    'User-Agent': 'Mozilla/5.0 (compatible; hk-cyber-digest; +https://github.com/nodeshk/hk-cyber-digest)',
    Connection: 'close'
  },
  customFields: { item: ['source'] }
});

function warn(message) {
  console.warn(inActions ? `::warning::${message}` : `WARN: ${message}`);
}

function readJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw new Error(`${filePath} is not valid JSON: ${err.message}`);
  }
}

const RETRYABLE_ERROR = /status code (429|5\d\d)|timed? ?out|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|ENOTFOUND|socket hang up/i;
const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function isRetryableError(err) {
  if (!err) return false;
  if (err.name === 'AggregateError') return true;
  if (RETRYABLE_ERROR.test(`${err.code || ''} ${err.message || ''}`)) return true;
  return Array.isArray(err.errors) && err.errors.some(isRetryableError);
}

export async function fetchWithRetry(fn, { retries = 2, baseDelayMs = 2000, sleep = defaultSleep } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt === retries || !isRetryableError(err)) throw err;
      await sleep(baseDelayMs * (2 ** attempt));
    }
  }
  throw lastErr;
}

async function fetchFeed(feed) {
  return fetchWithRetry(async () => {
    const parsed = await parser.parseURL(feed.url);
    if (!Array.isArray(parsed.items)) throw new Error('no items in feed');
    return parsed.items;
  }, { baseDelayMs: feed.aggregator ? 3000 : 2000 });
}

function writeStepSummary(lines) {
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
}

async function run() {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const feeds = getFeeds(LOOKBACK_DAYS);

  const results = new Array(feeds.length);
  const directJobs = feeds.map((feed, idx) => ({ feed, idx })).filter(({ feed }) => !feed.aggregator);
  const aggJobs = feeds.map((feed, idx) => ({ feed, idx })).filter(({ feed }) => feed.aggregator);

  const directPromise = Promise.allSettled(directJobs.map(({ feed }) => fetchFeed(feed)))
    .then(settled => settled.forEach((res, i) => { results[directJobs[i].idx] = res; }));

  // Stagger Google News queries slightly to reduce HTTP 429 throttling.
  const aggPromise = (async () => {
    for (let i = 0; i < aggJobs.length; i++) {
      if (i > 0) await defaultSleep(2500);
      const { feed, idx } = aggJobs[i];
      try {
        results[idx] = { status: 'fulfilled', value: await fetchFeed(feed) };
      } catch (reason) {
        results[idx] = { status: 'rejected', reason };
      }
    }
  })();

  await Promise.all([directPromise, aggPromise]);

  const feedStatus = [];
  const candidates = [];
  const certItems = [];

  results.forEach((result, idx) => {
    const feed = feeds[idx];
    const tier = feed.tier || 'other';
    if (result.status === 'rejected') {
      warn(`Feed failed: ${feed.name} (${feed.url}): ${result.reason?.message || result.reason}`);
      feedStatus.push({ name: feed.name, tier, ok: false, error: String(result.reason?.message || result.reason) });
      return;
    }
    const counts = { fetched: result.value.length, relevant: 0, undated: 0 };
    const isCert = Boolean(feed.cert);
    for (const raw of result.value) {
      const { item, skip } = normaliseFeedItem(raw, feed, { now, lookbackDays: LOOKBACK_DAYS });
      if (skip === 'undated') counts.undated++;
      if (!item) continue;
      if (isCert) certItems.push(item);
      if (!isRelevant(item, feed)) continue;
      counts.relevant++;
      candidates.push(item);
    }
    if (counts.undated) warn(`${feed.name}: skipped ${counts.undated} undated item(s)`);
    feedStatus.push({ name: feed.name, tier, ok: true, ...counts });
  });

  const failed = feedStatus.filter(f => !f.ok);
  if (failed.length === feeds.length) {
    throw new Error('All feeds failed — archive left unchanged. Check network access and feed URLs.');
  }

  // Primary direct/official sources first, then oldest first within the same rank.
  candidates.sort((a, b) => sourceRank(a.link) - sourceRank(b.link) || Date.parse(a.publishedAt) - Date.parse(b.publishedAt));

  const previousRaw = fs.existsSync(ARCHIVE_PATH) ? fs.readFileSync(ARCHIVE_PATH, 'utf8') : '[]';
  const archive = readJson(ARCHIVE_PATH, []);
  const overrides = readJson(OVERRIDES_PATH, {});
  const { items, added } = mergeCandidates(Array.isArray(archive) ? archive : [], candidates, { nowIso });
  const finalItems = finalise(items, overrides, { certItems });

  fs.mkdirSync('docs', { recursive: true });
  const nextRaw = `${JSON.stringify(finalItems, null, 2)}\n`;
  const changed = nextRaw !== previousRaw;
  if (changed) fs.writeFileSync(ARCHIVE_PATH, nextRaw);

  const addedIds = new Set(added.map(a => a.id));
  const newVisible = finalItems.filter(i => addedIds.has(i.id) && !i.hidden);
  const newIncidents = newVisible.filter(i => i.type === 'Incident');
  const newNews = newVisible.filter(i => i.type !== 'Incident');
  const emailItems = [...newIncidents, ...newNews];

  const hktToday = new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Hong_Kong' });
  let emailStatus;
  try {
    emailStatus = await sendDigestEmail(emailItems, { dateLabel: hktToday });
  } catch (err) {
    emailStatus = `failed: ${err.message}`;
    warn(`Email ${emailStatus}`);
  }

  fs.writeFileSync(STATUS_PATH, `${JSON.stringify({
    lastRunAt: nowIso,
    lookbackDays: LOOKBACK_DAYS,
    newItems: newVisible.length,
    newIncidents: newIncidents.length,
    totalItems: finalItems.filter(i => !i.hidden).length,
    feeds: feedStatus
  }, null, 2)}\n`);

  const summary = [
    `## HK Cyber Digest – ${hktToday}`,
    `- New items: **${newVisible.length}** (${newIncidents.length} incidents, ${newNews.length} policy/news; archive: ${finalItems.length}, ${changed ? 'updated' : 'unchanged'})`,
    `- Email: ${emailStatus}`,
    '',
    '| Feed | Status | Fetched | Relevant |',
    '|---|---|---|---|',
    ...feedStatus.map(f => `| ${f.name} | ${f.ok ? '✅' : `❌ ${String(f.error).replace(/[\r\n|]+/g, ' ')}`} | ${f.fetched ?? '-'} | ${f.relevant ?? '-'} |`),
    '',
    ...newVisible.map(i => `- [${i.title}](${i.link}) — ${i.source} (${i.severity})`)
  ];
  console.log(summary.join('\n'));
  writeStepSummary(summary);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  run()
    .catch(err => {
      console.error(inActions ? `::error::${err.message}` : err);
      process.exitCode = 1;
    })
    .finally(() => {
      http.globalAgent.destroy();
      https.globalAgent.destroy();
    });
}
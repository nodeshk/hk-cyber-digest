import fs from 'fs';
import Parser from 'rss-parser';
import nodemailer from 'nodemailer';

const parser = new Parser();

const FEEDS = [
  'https://govcert.gov.hk',
  'https://info.gov.hk',
  'https://bleepingcomputer.com',
  'https://therecord.media',
  'https://databreaches.net',
  'https://google.com("Hong+Kong"+OR+"HKID"+OR+"PCPD")+("data+breach"+OR+"cyber+attack"+OR+"ransomware"+OR+"data+leak")&hl=en-HK&gl=HK&ceid=HK:en',
  'https://google.com("香港"+OR+"私隱專員")+("資料外洩"+OR+"網絡攻擊"+OR+"勒索軟件")&hl=zh-HK&gl=HK&ceid=HK:zh-Hant'
];

const HK_TERMS = ['hong kong', 'hkcert', 'govcert', 'pcpd', 'hkid', '香港', '私隱專員'];
const CYBER_TERMS = ['breach', 'attack', 'ransomware', 'leak', 'vulnerability', '資料外洩', '網絡攻擊', '勒索軟件'];

function isRelevant(title = '', summary = '', feedUrl = '') {
  if (feedUrl.includes('govcert.gov.hk')) return true;
  const text = `${title} ${summary}`.toLowerCase();
  const hasHK = HK_TERMS.some(t => text.includes(t));
  const hasCyber = CYBER_TERMS.some(t => text.includes(t));
  return hasHK && hasCyber;
}

function getCriticality(title = '') {
  const t = title.toLowerCase();
  if (t.includes('ransomware') || t.includes('hkid') || t.includes('pcpd') || t.includes('勒索')) return 'High';
  return 'Medium';
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function safeHttpUrl(value = '') {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

// Simple word-overlap deduplication
function isDuplicate(title, existingTitles) {
  const words = new Set(title.toLowerCase().replace(/[^\w\s\u4e00-\u9fa5]/g, '').split(/\s+/).filter(w => w.length > 3));
  for (const prev of existingTitles) {
    const prevWords = new Set(prev.toLowerCase().replace(/[^\w\s\u4e00-\u9fa5]/g, '').split(/\s+/).filter(w => w.length > 3));
    const intersection = [...words].filter(x => prevWords.has(x));
    if (words.size > 0 && intersection.length / Math.min(words.size, prevWords.size) >= 0.6) return true;
  }
  return false;
}

async function run() {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const cutoff90Days = Date.now() - 90 * 24 * 60 * 60 * 1000;
  const newItems = [];
  const seenTitles = [];

  for (const url of FEEDS) {
    try {
      const feed = await parser.parseURL(url);
      for (const item of feed.items) {
        const pubDate = item.isoDate ? new Date(item.isoDate).getTime() : Date.now();
        if (pubDate < cutoff) continue;
        if (!isRelevant(item.title, item.contentSnippet, url)) continue;
        if (isDuplicate(item.title, seenTitles)) continue;

        seenTitles.push(item.title);
        newItems.push({
          title: item.title,
          date: new Date(pubDate).toLocaleString('en-HK', { timeZone: 'Asia/Hong_Kong' }),
          source: feed.title || new URL(url).hostname,
          summary: (item.contentSnippet || '').slice(0, 220) + '...',
          link: item.link,
          criticality: getCriticality(item.title),
          within90Days: pubDate >= cutoff90Days ? 'Yes' : 'No',
          status: 'Unverified'
        });
      }
    } catch (err) {
      console.error(`Failed feed ${url}:`, err.message);
    }
  }

  // Load existing archive for the website
  fs.mkdirSync('docs', { recursive: true });
  const archivePath = 'docs/incidents.json';
  const archive = fs.existsSync(archivePath) ? JSON.parse(fs.readFileSync(archivePath, 'utf8')) : [];
  const existingLinks = new Set(archive.map(i => i.link));
  const merged = [...newItems.filter(i => !existingLinks.has(i.link)), ...archive].slice(0, 100);
  fs.writeFileSync(archivePath, JSON.stringify(merged, null, 2));

  // Generate Website HTML (docs/index.html)
  const hktToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Hong_Kong' });
  const repositoryUrl = process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY
    ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}`
    : 'https://github.com/nodeshk/hk-cyber-digest';
  const workflowUrl = `${repositoryUrl}/actions/workflows/daily-digest.yml`;
  const notReported = 'Not reported';
  const rowsHtml = merged.map(i => {
    const severity = ['High', 'Medium'].includes(i.criticality) ? i.criticality : 'Not rated';
    const incidentTitle = escapeHtml(i.breachType || i.title || notReported);
    const incidentLink = safeHttpUrl(i.link);
    const incidentCell = incidentLink
      ? `<a href="${escapeHtml(incidentLink)}" target="_blank" rel="noopener noreferrer">${incidentTitle}</a>`
      : incidentTitle;

    return `
    <tr>
      <td>${escapeHtml(i.date || notReported)}</td>
      <td>${escapeHtml(i.within90Days || notReported)}</td>
      <td>${escapeHtml(i.status || 'Unverified')}</td>
      <td>${escapeHtml(i.citedByHKCERT || notReported)}</td>
      <td>${escapeHtml(i.sectorCategory || notReported)}</td>
      <td>${escapeHtml(i.industrySubCategory || notReported)}</td>
      <td>${escapeHtml(i.organisation || i.organization || notReported)}</td>
      <td>${incidentCell}</td>
      <td>${escapeHtml(i.compromisedData || i.summary || notReported)}</td>
      <td>${escapeHtml(i.estimatedAffectedCount ?? notReported)}</td>
      <td><span class="badge ${severity.toLowerCase().replace(/[^a-z]+/g, '-')}">${escapeHtml(severity)}</span></td>
      <td>${escapeHtml(i.source || notReported)}</td>
    </tr>`;
  }).join('');

  const webpageHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>HK Cyber Breach Monitor</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 1000px; margin: 2rem auto; padding: 0 1rem; color: #1e293b; }
    .table-wrap { overflow-x: auto; margin-top: 1rem; }
    table { width: 100%; min-width: 1500px; border-collapse: collapse; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 10px; text-align: left; vertical-align: top; }
    th { background: #f8fafc; position: sticky; top: 0; }
    .run-button { display: inline-block; padding: 8px 12px; border-radius: 4px; background: #166534; color: white; font-weight: bold; text-decoration: none; }
    .run-button:hover { background: #14532d; }
    .badge { padding: 3px 8px; border-radius: 4px; font-size: 12px; font-weight: bold; }
    .high { background: #fee2e2; color: #991b1b; }
    .medium { background: #fef3c7; color: #92400e; }
  </style>
</head>
<body>
  <h1>Hong Kong Cyber & Data Breach Digest</h1>
  <p>Last updated: <strong>${hktToday} 08:00 HKT</strong></p>
  <p><a class="run-button" href="${workflowUrl}">Run digest on GitHub</a></p>
  <div class="table-wrap">
    <table>
      <thead><tr><th>Date Reported</th><th>90-Day Window</th><th>Status</th><th>Cited by HKCERT</th><th>Sector Category</th><th>Industry Sub-Category</th><th>Organisation / Company Name</th><th>Breach Type &amp; Root Cause</th><th>Compromised Data Details</th><th>Estimated Affected Count</th><th>Severity</th><th>Source</th></tr></thead>
      <tbody>${rowsHtml || '<tr><td colspan="12">No incidents logged yet.</td></tr>'}</tbody>
    </table>
  </div>
</body>
</html>`;
  fs.writeFileSync('docs/index.html', webpageHtml);

  // Send Daily Email if new items found
  if (newItems.length > 0 && process.env.SMTP_HOST) {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: false,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });

    const emailBody = newItems.map((item, idx) => `
      <p><strong>${idx + 1}. ${item.title}</strong> [${item.criticality}]<br>
      Date: ${item.date} | Source: ${item.source}<br>
      ${item.summary}<br>
      <a href="${item.link}">Read article</a></p>
    `).join('<hr>');

    await transporter.sendMail({
      from: process.env.SMTP_USER,
      to: process.env.RECIPIENT_EMAIL,
      subject: `Daily Hong Kong Cyber Breach Digest - ${hktToday}`,
      html: `<h2>Daily Hong Kong Cyber Breach Digest (${hktToday})</h2>${emailBody}<p><a href="${process.env.SITE_URL || ''}">View Full Web Archive</a></p>`
    });
  }
}

run();
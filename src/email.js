import nodemailer from 'nodemailer';
import { escapeHtml, safeHttpUrl } from './text.js';

const fmt = iso => new Date(iso).toLocaleString('en-HK', { timeZone: 'Asia/Hong_Kong', dateStyle: 'medium', timeStyle: 'short' });

export function renderEmail(items, { dateLabel, siteUrl }) {
  const body = items.map((item, idx) => {
    const link = safeHttpUrl(item.link);
    const meta = [item.type, item.severity && `Severity: ${item.severity}`, item.organisation, item.sectorCategory]
      .filter(Boolean).map(escapeHtml).join(' · ');
    return `
      <p><strong>${idx + 1}. ${escapeHtml(item.title)}</strong><br>
      <small>${escapeHtml(fmt(item.publishedAt))} HKT · ${escapeHtml(item.source)}</small><br>
      <small>${meta}</small><br>
      ${item.summary ? `${escapeHtml(item.summary)}<br>` : ''}
      ${link ? `<a href="${escapeHtml(link)}">Read article</a>` : ''}</p>`;
  }).join('<hr>');
  const site = safeHttpUrl(siteUrl || '');
  return `<h2>Hong Kong Cyber Incident Digest (${escapeHtml(dateLabel)})</h2>${body}` +
    (site ? `<p><a href="${escapeHtml(site)}">View the full archive</a></p>` : '');
}

/** Sends the digest if SMTP is configured. Returns a short status string. */
export async function sendDigestEmail(items, { dateLabel, env = process.env }) {
  if (items.length === 0) return 'skipped (no new items)';
  if (!env.SMTP_HOST) return 'skipped (SMTP_HOST not set)';
  if (!env.RECIPIENT_EMAIL) return 'skipped (RECIPIENT_EMAIL not set)';
  const from = (env.SMTP_FROM || env.SMTP_USER || '').trim();
  if (!from) return 'skipped (SMTP_FROM / SMTP_USER not set)';

  const rawPort = Number(env.SMTP_PORT);
  const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 587;
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port,
    secure: port === 465, // implicit TLS on 465; STARTTLS otherwise
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined
  });
  await transporter.sendMail({
    from,
    to: env.RECIPIENT_EMAIL,
    subject: `HK Cyber Incident Digest – ${dateLabel} (${items.length} new)`,
    html: renderEmail(items, { dateLabel, siteUrl: env.SITE_URL })
  });
  return `sent ${items.length} item(s)`;
}

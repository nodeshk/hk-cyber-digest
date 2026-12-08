# HK Cyber Digest

An automated, incrementally maintained archive and web monitor of cybersecurity incidents and data breaches affecting Hong Kong. Runs daily via GitHub Actions, publishes to GitHub Pages, and optionally sends an email digest when new items appear.

## Architecture

- [`src/digest.js`](src/digest.js) — Entry point. Fetches RSS feeds in parallel, merges new items into `docs/incidents.json` (rewriting only when the archive changes), writes `docs/status.json` and the GitHub Actions step summary, and sends the optional email digest.
- [`src/feeds.js`](src/feeds.js) — Verified RSS/Atom feeds covering HK official channels (`GovCERT.HK`, `HK Government Press Releases` EN/ZH, `HKCERT` EN/ZH), international security news (`The Record`, `BleepingComputer`), and English / Traditional Chinese Google News queries scaled by `LOOKBACK_DAYS`.
- [`src/classify.js`](src/classify.js) — Relevance filtering (word-boundary keyword matching, false-friend stripping, official vs. general feed rules), `Incident` vs. `Policy / News` typing, heuristic enrichment (`organisation`, `sectorCategory`, `industrySubCategory`, `breachType`, `compromisedData`, `estimatedAffectedCount`), and multi-signal `severity`.
- [`src/archive.js`](src/archive.js) — Item normalisation, legacy format migration, cross-run deduplication (canonical link, single-organisation match within 5 days, and CJK-aware title similarity), HKCERT citation detection, override/addition merging, and uncapped newest-first sorting.
- [`src/text.js`](src/text.js) — HTML escaping, HTTP(S) URL validation, link canonicalisation, title/source cleaning, and CJK-bigram tokenisation.
- [`src/email.js`](src/email.js) — Escaped HTML email rendering and SMTP delivery (supporting implicit TLS on port 465 and STARTTLS otherwise).
- [`docs/incidents.json`](docs/incidents.json) — Persistent archive of incidents and related news (newest first).
- [`docs/index.html`](docs/index.html) — Static client-side web UI reading `incidents.json` and `status.json`, with search, type/severity/period filters, pagination, live 90-day badge, auto-hidden empty columns, and feed health details.
- `docs/status.json` — Per-run metadata and feed health (git-ignored, generated during CI and deployed to GitHub Pages).

## Local Usage

Requires Node.js 20+ (22 recommended).

```bash
# Install exact dependencies
npm ci

# Run unit tests
npm test

# Fetch feeds from the last 7 days and update docs/incidents.json + docs/status.json
npm run build

# Backfill with a wider look-back window (e.g. 30 days)
LOOKBACK_DAYS=30 npm run build
```

## Manual Curation (`data/overrides.json`)

Edit [`data/overrides.json`](data/overrides.json) to verify, correct, hide, or manually add entries. Every run recomputes derived fields (`type`, `organisation`, `sectorCategory`, `industrySubCategory`, `breachType`, `compromisedData`, `estimatedAffectedCount`, `severity`), `status`, and `hidden` and reapplies `overrides` and `additions`, so removing overrides to those fields reverts the item on the next build (whereas raw feed fields like `title`/`summary` and sticky `citedByHKCERT` do not).

You can hover over any table row on the web page to see its entry ID (`ID: <id>`).

```json
{
  "overrides": {
    "a1b2c3d4e5f6": {
      "status": "Verified",
      "organisation": "Hong Kong Baptist Hospital",
      "estimatedAffectedCount": 1244,
      "severity": "High"
    },
    "deadbeef1234": {
      "hidden": true
    }
  },
  "additions": [
    {
      "title": "Example Organisation discloses data breach",
      "publishedAt": "2026-12-01T08:00:00Z",
      "link": "https://example.com/advisory",
      "source": "PCPD",
      "summary": "Confirmed breach affecting customer contact details."
    }
  ]
}
```

## GitHub Actions & Optional Email Digest

The workflow in [`.github/workflows/daily-digest.yml`](.github/workflows/daily-digest.yml) runs daily at `00:00 UTC` (`08:00 HKT`) and supports manual dispatch with an optional `lookback_days` input. It only commits when `docs/incidents.json` has changed.

To enable email notifications for newly detected entries, configure these repository secrets:

- `SMTP_HOST` — SMTP server hostname (required to enable email)
- `SMTP_PORT` — SMTP port (default `587`; `465` uses implicit TLS)
- `SMTP_USER` — SMTP username (also used as fallback `From` address)
- `SMTP_PASS` — SMTP password
- `SMTP_FROM` — Optional sender address overriding `SMTP_USER`
- `RECIPIENT_EMAIL` — Destination email address (required to enable email)

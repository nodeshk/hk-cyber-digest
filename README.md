# HK Cyber Digest

An automated, incrementally maintained archive and web monitor of cybersecurity incidents and data breaches affecting Hong Kong. Runs daily via GitHub Actions, publishes to GitHub Pages, and optionally sends an email digest when new items appear.

## Architecture

- [`src/digest.js`](src/digest.js) — Entry point. Fetches 17 tiered RSS/Atom feeds (prioritising direct official and HK local sources, with exponential backoff on HTTP 429/5xx and staggered Google News queries), merges new items into `docs/incidents.json` (rewriting only when the archive changes), writes `docs/status.json` and the GitHub Actions step summary, and sends the optional email digest.
- [`src/feeds.js`](src/feeds.js) — 17 tiered RSS/Atom feeds covering HK official regulators (`GovCERT.HK`, `HK Government Press Releases` EN/ZH, `HKMA` EN/ZH, `SFC`), `HKCERT`, direct HK local news (`RTHK` EN/ZH, `SCMP (Hong Kong)`, `Hong Kong Free Press`), HK portals & tech outlets (`Yahoo 新聞 (香港)`, `Unwire.hk`, `NewMobileLife`), international security (`The Record`), and English / Traditional Chinese Google News queries scaled by `LOOKBACK_DAYS`.
- [`src/classify.js`](src/classify.js) — Bilingual EN/ZH (including Cantonese spelling) relevance filtering, false-friend and negated-data stripping, `Incident` vs. `Policy / News` typing, conservative organisation extraction with bilingual alias canonicalisation (`canonicalOrg`), conjoined and Chinese-numeral affected counts, sector noise filtering, and multi-signal `severity`.
- [`src/archive.js`](src/archive.js) — Item normalisation, legacy format migration, primary-source promotion (`sourceRank`: official > direct publisher > aggregator) with stable IDs, cross-run deduplication (canonical link, `canonicalOrg` within 5 days, same-type CJK-aware similarity), cross-report field enrichment in `finalise()`, `Official` / `Unverified` status tagging, HKCERT citation detection, override/addition merging, and uncapped newest-first sorting.
- [`src/text.js`](src/text.js) — HTML escaping, HTTP(S) URL validation, link canonicalisation, title/source cleaning, and CJK-bigram tokenisation.
- [`src/email.js`](src/email.js) — Escaped HTML email rendering and SMTP delivery (supporting implicit TLS on port 465 and STARTTLS otherwise).
- [`docs/incidents.json`](docs/incidents.json) — Persistent archive of incidents and related news (newest first).
- [`docs/index.html`](docs/index.html), [`docs/styles.css`](docs/styles.css), [`docs/app.js`](docs/app.js) — Rewritten editorial web ledger reading `incidents.json` and `status.json`, with executive KPI strip, interactive sector bar/chips, segmented tabs, Cards/Table views, search across coverage, CSV export, click-to-copy IDs, and tiered feed health drawer.
- `docs/status.json` — Per-run metadata and tiered feed health (git-ignored, generated during CI and deployed to GitHub Pages).

## Local Usage

Requires Node.js 20+ (22 recommended). Because the rewritten frontend fetches `incidents.json` and `status.json`, serve `docs/` over HTTP when previewing locally (e.g., `npx serve docs`).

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

Click or hover any entry's `ID` button on the web page to copy its entry ID (`ID: <id>`).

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

The workflow in [`.github/workflows/daily-digest.yml`](.github/workflows/daily-digest.yml) runs on pushes to `master` (updating `docs/**`, `src/**`, `data/**`, or workflow config), daily at `00:00 UTC` (`08:00 HKT`), and on manual dispatch with an optional `lookback_days` input. It only commits when `docs/incidents.json` has changed.

To enable email notifications for newly detected entries, configure these repository secrets:

- `SMTP_HOST` — SMTP server hostname (required to enable email)
- `SMTP_PORT` — SMTP port (default `587`; `465` uses implicit TLS)
- `SMTP_USER` — SMTP username (also used as fallback `From` address)
- `SMTP_PASS` — SMTP password
- `SMTP_FROM` — Optional sender address overriding `SMTP_USER`
- `RECIPIENT_EMAIL` — Destination email address (required to enable email)

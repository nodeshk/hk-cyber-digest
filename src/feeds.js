// Tiered feed sources returning verified RSS/Atom XML (no HTML scraping or anti-bot bypassing).
//  - official:   HK government / regulator feed (assumed HK-scoped; requires strong cyber term).
//  - hkLocal:    Direct HK local news section (HK-scoped; requires strong cyber term).
//  - aggregator: Google News search results (EN/ZH) with " - Publisher" suffixes.
//  - cert:       HKCERT / GovCERT feeds used to fill "Cited by HKCERT".
// Mixed feeds (Yahoo HK, Unwire, NewMobileLife, The Record) must match a cyber term AND either
// an HK geographic term or a known HK organisation.

const googleNews = (query, lang) => {
  const params = lang === 'zh'
    ? 'hl=zh-HK&gl=HK&ceid=HK:zh-Hant'
    : 'hl=en-HK&gl=HK&ceid=HK:en';
  return `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&${params}`;
};

export function getFeeds(lookbackDays = 7) {
  const days = Math.max(1, Math.round(Number(lookbackDays) || 7));
  return [
    // Official Hong Kong government & financial regulators
    { name: 'GovCERT.HK', url: 'https://www.govcert.gov.hk/en/rss_security_alerts.xml', official: true, cert: true, tier: 'official' },
    { name: 'HK Government Press Releases', url: 'https://www.info.gov.hk/gia/rss/general_en.xml', official: true, tier: 'official' },
    { name: '政府新聞公報', url: 'https://www.info.gov.hk/gia/rss/general_zh.xml', official: true, tier: 'official' },
    { name: 'HKMA', url: 'https://www.hkma.gov.hk/eng/other-information/rss/rss_press-release.xml', official: true, tier: 'official' },
    { name: '金管局', url: 'https://www.hkma.gov.hk/chi/other-information/rss/rss_press-release.xml', official: true, tier: 'official' },
    { name: 'SFC', url: 'https://www.sfc.hk/en/RSS-Feeds/Press-releases', official: true, tier: 'official' },

    // CERT
    { name: 'HKCERT', url: 'https://www.hkcert.org/getrss/security-news', cert: true, tier: 'cert' },

    // Direct HK local news feeds (HK-scoped sections, direct publisher URLs)
    { name: 'RTHK', url: 'https://rthk.hk/rthk/news/rss/e_expressnews_elocal.xml', hkLocal: true, tier: 'hk_news' },
    { name: '香港電台', url: 'https://rthk.hk/rthk/news/rss/c_expressnews_clocal.xml', hkLocal: true, tier: 'hk_news' },
    { name: 'SCMP (Hong Kong)', url: 'https://www.scmp.com/rss/2/feed', hkLocal: true, tier: 'hk_news' },
    { name: 'Hong Kong Free Press', url: 'https://hongkongfp.com/feed/', hkLocal: true, tier: 'hk_news' },

    // Direct HK news portals & tech outlets (mixed HK + global coverage)
    { name: 'Yahoo 新聞 (香港)', url: 'https://hk.news.yahoo.com/rss', tier: 'hk_news' },
    { name: 'Unwire.hk', url: 'https://unwire.hk/feed/', tier: 'hk_tech' },
    { name: 'NewMobileLife', url: 'https://www.newmobilelife.com/feed/', tier: 'hk_tech' },

    // International security coverage
    { name: 'The Record', url: 'https://therecord.media/feed', tier: 'intl' },

    // Supplementary Google News searches (English + Traditional Chinese)
    {
      name: 'Google News (EN)',
      url: googleNews(`("Hong Kong" OR HKID OR PCPD) ("data breach" OR cyberattack OR "cyber attack" OR ransomware OR "data leak" OR hacked) when:${days}d`, 'en'),
      aggregator: true,
      tier: 'aggregator'
    },
    {
      name: 'Google News (繁)',
      url: googleNews(`(香港 OR 私隱專員 OR 私隱公署) (資料外洩 OR 資料外泄 OR 網絡攻擊 OR 網攻 OR 勒索軟件 OR 黑客 OR 外洩 OR 外泄) when:${days}d`, 'zh'),
      aggregator: true,
      tier: 'aggregator'
    }
  ];
}

export const FEEDS = getFeeds();

// Feed sources. Every URL here must return RSS/Atom XML (not an HTML homepage).
//  - official:   HK government feed. Items are assumed HK-related but cover all
//                topics, so they must contain an unambiguous cyber term.
//  - aggregator: Google News. Titles carry a " - Publisher" suffix and the real
//                publisher is used as the item's source.
//  - cert:       HKCERT / GovCERT. Used to fill the "Cited by HKCERT" column.
// All other feeds must mention Hong Kong and a cyber term to be included.

const googleNews = (query, lang) => {
  const params = lang === 'zh'
    ? 'hl=zh-HK&gl=HK&ceid=HK:zh-Hant'
    : 'hl=en-HK&gl=HK&ceid=HK:en';
  return `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&${params}`;
};

export function getFeeds(lookbackDays = 7) {
  const days = Math.max(1, Math.round(Number(lookbackDays) || 7));
  return [
    // Hong Kong official sources
    { name: 'GovCERT.HK', url: 'https://www.govcert.gov.hk/en/rss_security_alerts.xml', official: true, cert: true },
    { name: 'HK Government Press Releases', url: 'https://www.info.gov.hk/gia/rss/general_en.xml', official: true },
    { name: '政府新聞公報', url: 'https://www.info.gov.hk/gia/rss/general_zh.xml', official: true },
    { name: 'HKCERT', url: 'https://www.hkcert.org/getrss/security-news', cert: true },
    { name: 'HKCERT (中文)', url: 'https://www.hkcert.org/tc/getrss/security-news', cert: true },

    // International security news (filtered for Hong Kong relevance)
    // Note: DataBreaches.net /feed/ returns an anti-bot HTML challenge page; Google News covers its HK stories.
    { name: 'The Record', url: 'https://therecord.media/feed' },
    { name: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/' },

    // Google News searches (English + Traditional Chinese)
    {
      name: 'Google News (EN)',
      url: googleNews(`("Hong Kong" OR HKID OR PCPD) ("data breach" OR cyberattack OR "cyber attack" OR ransomware OR "data leak" OR hacked) when:${days}d`, 'en'),
      aggregator: true
    },
    {
      name: 'Google News (繁)',
      url: googleNews(`(香港 OR 私隱專員) (資料外洩 OR 網絡攻擊 OR 勒索軟件 OR 黑客 OR 外洩) when:${days}d`, 'zh'),
      aggregator: true
    }
  ];
}

export const FEEDS = getFeeds();

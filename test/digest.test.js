import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  canonicalLink,
  cleanSource,
  cleanTitle,
  compileTerms,
  escapeHtml,
  makeId,
  safeHttpUrl,
  similarity,
  tokens
} from '../src/text.js';
import {
  affectedCount,
  breachType,
  canonicalOrg,
  classify,
  compromisedData,
  eventType,
  isRelevant,
  organisation,
  sector,
  severity
} from '../src/classify.js';
import {
  DAY_MS,
  finalise,
  findDuplicate,
  isCitedByHKCERT,
  mergeCandidates,
  migrateLegacy,
  normaliseFeedItem,
  sourceRank
} from '../src/archive.js';
import { renderEmail, sendDigestEmail } from '../src/email.js';
import { fetchWithRetry } from '../src/digest.js';

describe('text helpers', () => {
  it('escapes HTML special characters', () => {
    assert.equal(
      escapeHtml(`<script>"alert"&'1'</script>`),
      '&lt;script&gt;&quot;alert&quot;&amp;&#39;1&#39;&lt;/script&gt;'
    );
  });

  it('validates HTTP/HTTPS URLs only', () => {
    assert.equal(safeHttpUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
    assert.equal(safeHttpUrl('http://example.com/'), 'http://example.com/');
    assert.equal(safeHttpUrl('javascript:alert(1)'), '');
    assert.equal(safeHttpUrl('data:text/html,hi'), '');
    assert.equal(safeHttpUrl('not a url'), '');
  });

  it('canonicalises URLs across tracking parameters, scheme, www, and trailing slash', () => {
    const a = canonicalLink('http://www.Example.com/news/post/?utm_source=x&id=2&fbclid=y#top');
    const b = canonicalLink('https://example.com/news/post?id=2');
    assert.equal(a, b);
    assert.equal(a, 'https://example.com/news/post?id=2');
    assert.equal(makeId('http://www.example.com/a/?utm_medium=1'), makeId('https://example.com/a'));
  });

  it('cleans source names and Google News publisher suffixes including zero-width chars', () => {
    assert.equal(cleanSource('\u200b- IT PRO Magazine '), 'IT PRO Magazine');
    assert.equal(
      cleanTitle('\u200b水務署公布\u200b資訊保安事故 - 香港電台', '香港電台'),
      '水務署公布資訊保安事故'
    );
    assert.equal(
      cleanTitle('Fortinet：資料外洩潮警示香港 - - IT PRO Magazine', '- IT PRO Magazine'),
      'Fortinet：資料外洩潮警示香港'
    );
  });

  it('tokenises English, comma-formatted numbers, and CJK bigrams while filtering generic breach words', () => {
    const tEn = tokens('Hong Kong Adventist Hospital hack exposes 1,244 patients');
    assert.ok(tEn.has('adventist'));
    assert.ok(tEn.has('hospital'));
    assert.ok(tEn.has('1244'));
    assert.ok(!tEn.has('hong'));
    assert.ok(!tEn.has('hack'));

    const tZhA = tokens('香港會計師公會遭黑客入侵 11萬名會員及學生個人資料被盜取');
    const tZhB = tokens('香港會計師公會資訊系統遭黑客入侵 11萬人個人資料外洩');
    assert.ok(tZhA.has('會計'));
    assert.ok(tZhA.has('計師'));
    assert.ok(!tZhA.has('香港'));
    assert.ok(!tZhA.has('外洩'));
    assert.ok(similarity(tZhA, tZhB) >= 0.45);
  });

  it('matches compiled terms on word boundaries for English and substrings for CJK', () => {
    const m = compileTerms(['hack', 'leak', '資料外洩']);
    assert.equal(m('System hack reported'), true);
    assert.equal(m('Living in a shack'), false);
    assert.equal(m('Data leak detected'), true);
    assert.equal(m('Leaked records found'), false);
    assert.equal(m('機構發生資料外洩事件'), true);
  });
});

describe('classifier', () => {
  it('filters relevance for official, hkLocal, and mixed feeds and rejects false friends', () => {
    const officialFeed = { official: true, url: 'https://www.info.gov.hk/gia/rss/general_en.xml' };
    const certFeed = { official: true, cert: true, url: 'https://www.govcert.gov.hk/en/rss_security_alerts.xml' };
    const hkLocalFeed = { hkLocal: true, url: 'https://rthk.hk/rthk/news/rss/e_expressnews_elocal.xml' };
    const hkTechFeed = { name: 'Unwire.hk', url: 'https://unwire.hk/feed/' };
    const newsFeed = { name: 'The Record', url: 'https://therecord.media/feed' };

    assert.equal(isRelevant({ title: 'WSD reports unauthorised access to system' }, officialFeed), true);
    assert.equal(isRelevant({ title: 'Breach of tenancy conditions in Kowloon' }, officialFeed), false);
    assert.equal(isRelevant({ title: 'Security Alert (A26-12-08): Multiple Vulnerabilities in Synology Products' }, certFeed), false);

    // hkLocal accepts HK cyber events even without the literal phrase "Hong Kong", while rejecting legal/movement breaches
    assert.equal(isRelevant({ title: 'Broadway Circuit cyberattack affects 30,000 members' }, hkLocalFeed), true);
    assert.equal(isRelevant({ title: '百老匯院線受網絡攻擊涉三萬會員電話電郵等 不涉信用卡資料' }, hkLocalFeed), true);
    assert.equal(isRelevant({ title: 'Hong Kong national security police arrest activist Lee Ying-chi over alleged breach of movement restriction order' }, hkLocalFeed), false);

    // Mixed HK tech feeds accept known HK organisations and Cantonese variants without literal "香港", while rejecting foreign software alerts
    assert.equal(isRelevant({ title: '百老匯院線遇網攻 約 3 萬會員資料外泄' }, hkTechFeed), true);
    assert.equal(isRelevant({ title: 'TeamViewer 客戶端漏洞 CVSS 滿分 10.0 官方急推全平台更新' }, hkTechFeed), false);

    assert.equal(isRelevant({ title: 'Hong Kong insurer hit by data breach' }, newsFeed), true);
    assert.equal(isRelevant({ title: 'US hospital hit by ransomware' }, newsFeed), false);
    assert.equal(isRelevant({ title: 'Hong Kong man suffers heart attack' }, newsFeed), false);
    assert.equal(isRelevant({ title: 'Gas leak reported in Hong Kong building' }, newsFeed), false);
    assert.equal(isRelevant({ title: 'Hong Kong landlord cites breach of contract' }, newsFeed), false);
    assert.equal(isRelevant({ title: '香港保險箱都要錢', summary: '' }, newsFeed), false);
  });

  it('distinguishes incidents from policy, commentary, roundups, advisories, and tips', () => {
    assert.equal(eventType({ title: 'WSD reports information security incident', summary: 'illegal access through hacking' }), 'Incident');
    assert.equal(eventType({ title: '香港水務署電子申請系統被黑客入侵 涉1400名系統用戶' }), 'Incident');
    assert.equal(eventType({ title: '香港會計師公會資訊系統遭黑客入侵 11萬人個人資料外洩' }), 'Incident');
    assert.equal(eventType({ title: 'Hong Kong Adventist Hospital hack exposes data of 1,244 patients' }), 'Incident');
    assert.equal(eventType({ title: 'Hong Kong Baptist Hospital data breach under health department probe' }), 'Incident');
    assert.equal(eventType({ title: 'Law Society suffers data breach' }), 'Incident');
    assert.equal(eventType({ title: 'Hong Kong Law Society confirms ransomware attack' }), 'Incident');
    assert.equal(eventType({ title: '香港生產力促進局資料外洩' }), 'Incident');
    assert.equal(eventType({ title: '香港大學模擬系統資料外洩' }), 'Incident');
    assert.equal(eventType({ title: '香港再有保險公司資料外洩 金融監管機構聯合示警' }), 'Incident');
    assert.equal(eventType({ title: 'Broadway Circuit cyberattack affects 30,000 members' }), 'Incident');
    assert.equal(eventType({ title: '百老匯院線遇網攻 約 3 萬會員電話及生日等資料受影響' }), 'Incident');

    assert.equal(eventType({ title: 'Hong Kong plans mandatory data breach reporting law after wave of cyberattacks' }), 'Policy / News');
    assert.equal(eventType({ title: 'Hong Kong confirms plans for mandatory data breach reporting law' }), 'Policy / News');
    assert.equal(eventType({ title: 'Hong Kong to mandate data breach reporting after surge in cyberattacks' }), 'Policy / News');
    assert.equal(eventType({ title: 'Editorial | Hong Kong right to step up war on cyberattacks' }), 'Policy / News');
    assert.equal(eventType({ title: '日本Daiso$5密碼簿賣斷市！香港339宗資料外洩手抄更安全？' }), 'Policy / News');
    assert.equal(eventType({ title: '香港單月345萬人次個人資料「裸跑」外洩 4招可保一命！' }), 'Policy / News');
    assert.equal(eventType({ title: '永明金融資料外洩 私隱專員指企業要下定決心做好網絡保護措施' }), 'Policy / News');
    assert.equal(eventType({ title: '這一個月，香港有什麼私隱被外洩？ 最少 28 機構「失守」 累計逾 400 萬人次受影響' }), 'Policy / News');
    assert.equal(eventType({ title: 'At Least Seven Hong Kong Insurers Hit by Hackers as Four Regulators Jointly Warn Public Against Targeted Scams' }), 'Policy / News');
    assert.equal(eventType({ title: '方國珊｜個人資料接連外洩 香港須補齊數碼安全防線' }), 'Policy / News');
    assert.equal(eventType({ title: 'Standard Chartered suspends online services in Hong Kong to improve cybersecurity' }), 'Policy / News');
    assert.equal(eventType({ title: '康文署籲提防偽冒城市售票網虛假網址 已交警方跟進' }), 'Policy / News');
    assert.equal(eventType({ title: 'Evening News on TV32 - Dec 6' }), 'Policy / News');
    assert.equal(eventType({ title: 'Hong Kong SMEs seek regular cyber vulnerability checks and subsidised protection' }), 'Policy / News');
    assert.equal(eventType({ title: '至少7間保險公司資料外洩保監局促審視系統' }), 'Policy / News');
    assert.equal(eventType({ title: '四監管機構聯防堵資料外洩詐騙金管局促銀行準備「遲早受影響」 年底展開試點測試' }), 'Policy / News');
    assert.equal(eventType({ title: '【愚公移山】會計師公會11 萬人資料外洩：當個人資料在暗網「裸奔」，我們為何還在用石器時代的身份核實？' }), 'Policy / News');
  });

  it('extracts organisations conservatively without rejecting valid A/T/W names or grabbing CJK junk', () => {
    assert.equal(organisation('Hong Kong Baptist Hospital data breach under health department probe'), 'Hong Kong Baptist Hospital');
    assert.equal(organisation('Manulife becomes latest Hong Kong insurer hit by data breach'), 'Manulife');
    assert.equal(organisation('WSD reports information security incident'), 'WSD');
    assert.equal(organisation('AIA hit by data breach'), 'AIA');
    assert.equal(organisation('Apple confirms data breach affecting Hong Kong users'), 'Apple');
    assert.equal(organisation('WhatsApp hacked in Hong Kong'), 'WhatsApp');
    assert.equal(organisation('Cyberport hit by ransomware attack'), 'Cyberport');
    assert.equal(organisation('The Jockey Club suffers data breach'), 'The Jockey Club');
    assert.equal(organisation('Data on 110,000 at Hong Kong accounting body offered for US$300 on dark web'), 'Hong Kong accounting body');
    assert.equal(organisation('Seller on dark web lists data on 110,000 at Hong Kong accounting body for US$300'), 'Hong Kong accounting body');
    assert.equal(organisation('Broadway Circuit cyberattack affects 30,000 members'), 'Broadway Circuit');
    assert.equal(organisation('Broadway Circuit detects cyberattack compromising personal data of 30,000 members'), 'Broadway Circuit');
    assert.equal(organisation('Breach at Hong Kong cinema chain Broadway Circuit exposes data of 30,000 members'), 'Broadway Circuit');
    assert.equal(organisation('Suspected cyberattack at HKMU compromises personal data of over 670,000 people'), 'HKMU');
    assert.equal(organisation('Standard Chartered Online Banking Outage Exceeded 24 Hours After Cyberattack, Raising Firewall Concerns'), 'Standard Chartered');

    assert.equal(organisation('資料外洩｜宏利應用程式遭入侵 私隱公署：涉近7萬名客戶資料'), '宏利');
    assert.equal(organisation('宏利有應用程式疑遭黑客入侵'), '宏利');
    assert.equal(organisation('宏利保險醫生交表程式疑遭黑客入侵'), '宏利保險');
    assert.equal(organisation('水務署5個電子申請系統遭黑客入侵'), '水務署');
    assert.equal(organisation('都大上月資料外泄'), '都大');
    assert.equal(organisation('浸信會醫院資料疑外洩私隱公署：兩度接通報涉102病人及員工'), '浸信會醫院');
    assert.equal(organisation('資料外洩 │八達通：約60萬項轉數快收款人資料外洩'), '八達通');
    assert.equal(organisation('香港會計師公會資訊系統遭黑客入侵 11萬人個人資料外洩'), '香港會計師公會');
    assert.equal(organisation('【資料外洩】香港會計師公會遭黑客入侵 約11萬名會員及學生個人資料外洩 會財局限4周內提交報告'), '香港會計師公會');
    assert.equal(organisation('資料外洩｜疑香港會計師公會逾11萬人資料暗網兜售 專家指與都大資料賣家屬同一戶口'), '香港會計師公會');
    assert.equal(organisation('百老匯院線受網絡攻擊涉三萬會員電話電郵等 不涉信用卡資料'), '百老匯院線');
    assert.equal(organisation('百老匯院線遇網攻 約 3 萬會員電話及生日等資料受影響'), '百老匯院線');
    assert.equal(organisation('香港“八達通”遭網絡攻擊 60萬人資料被存取'), '八達通');
    assert.equal(organisation('香港大學遭黑客入侵'), '香港大學');
    assert.equal(organisation('都大資料外洩丨私隱公署:事件或影響約67萬個人資料'), '都大');
    assert.equal(organisation('\u200b水務署公布資訊保安事故'), '水務署');

    assert.equal(organisation('A Hong Kong insurer suffers data breach'), '');
    assert.equal(organisation('At Least Seven Hong Kong Insurers Hit by Hackers'), '');
    assert.equal(organisation('The police confirms cyberattack'), '');
    assert.equal(organisation('The company suffers data breach'), '');
    assert.equal(organisation('香港大學模擬網絡攻擊演習後遭黑客入侵'), '');
    assert.equal(organisation('Hong Kong plans mandatory data breach reporting law'), '');
    assert.equal(organisation('Hong Kong to mandate data breach reporting after surge in cyberattacks'), '');
    assert.equal(organisation('香港再有保險公司資料外洩 金融監管機構聯合示警'), '');
  });

  it('parses affected counts including CJK commas, Chinese numerals, conjoined totals, and deduplicated overlaps', () => {
    assert.equal(affectedCount('exposes 110,000 people’s records'), 110000);
    assert.equal(affectedCount('exposes data of 1,244 patients'), 1244);
    assert.equal(affectedCount('1,200 staff and 5,000 customers affected'), 6200);
    assert.equal(affectedCount('涉1400名系統用戶'), 1400);
    assert.equal(affectedCount('涉1,400名系統用戶'), 1400);
    assert.equal(affectedCount('涉三萬會員電話電郵等'), 30000);
    assert.equal(affectedCount('十二萬人資料外洩'), 120000);
    assert.equal(affectedCount('涉約6,578名經紀及68,667名客戶個人資料'), 75245);
    assert.equal(affectedCount('事件或影響約67萬個人資料'), 670000);
    assert.equal(affectedCount('香港339宗資料外洩手抄更安全？'), null);
  });

  it('classifies sectors cleanly, strips negated data types, gates Policy/News fields, and rebalances severity', () => {
    const out = classify({
      title: 'Hong Kong Adventist Hospital hack exposes data of 1,244 patients',
      summary: 'HKID numbers and medical records leaked'
    });
    assert.equal(out.type, 'Incident');
    assert.equal(out.sectorCategory, 'Healthcare');
    assert.equal(out.industrySubCategory, 'Hospital / clinic');
    assert.ok(out.breachType.includes('Hacking'));
    assert.ok(out.compromisedData.includes('HKID numbers'));
    assert.ok(out.compromisedData.includes('Medical records'));
    assert.equal(out.severity, 'High');

    // Negated fields and password-reset remediation must not trigger Payment card data or Credentials
    const broadway = classify({
      title: '百老匯院線受網絡攻擊涉800會員電話電郵等 不涉信用卡資料',
      summary: 'No credit card data compromised'
    });
    assert.equal(broadway.compromisedData, 'Phone numbers, Email addresses');
    assert.equal(broadway.severity, 'Medium');
    assert.equal(compromisedData('no passwords or medical records involved; emails leaked'), 'Email addresses');
    assert.equal(compromisedData('並沒有儲存任何相關信用卡資訊，會先為所有受影響的會員重設密碼'), '');

    // Regulator probe in another sector must not taint private incidents with Government & Public
    const baptist = classify({ title: 'Hong Kong Baptist Hospital data breach under health department probe' });
    assert.equal(baptist.sectorCategory, 'Healthcare');
    assert.equal(baptist.severity, 'Medium'); // no highImpact term, count < 1000 / null, no compromisedData

    // Unrelated commentary mention after 專家指 must not pollute primary sector
    const hkicpaCable = classify({ title: '資料外洩｜疑香港會計師公會逾11萬人資料暗網兜售 專家指與都大資料賣家屬同一戶口' });
    assert.equal(hkicpaCable.sectorCategory, 'Professional bodies & NGOs');

    // Policy / News roundups and advice pieces must not receive victim counts or compromisedData
    const roundup = classify({ title: '香港單月345萬人次個人資料「裸跑」外洩 4招可保一命！' });
    assert.equal(roundup.type, 'Policy / News');
    assert.equal(roundup.estimatedAffectedCount, null);
    assert.equal(roundup.compromisedData, '');
    assert.equal(roundup.severity, 'Low');

    const safeBoxAdvice = classify({ title: '黑客入侵｜保險箱都要錢 私隱專員提醒企業將網絡安全納營運成本' });
    assert.equal(safeBoxAdvice.type, 'Policy / News');
    assert.equal(safeBoxAdvice.sectorCategory, '');

    assert.equal(sector('防護軟件買完無開過').sectorCategory, '');
    assert.equal(severity({ type: 'Policy / News', text: 'ransomware', count: 100000, sectorCategory: 'Healthcare' }), 'Low');
    assert.equal(severity({ type: 'Incident', text: 'data breach at clinic', count: null, sectorCategory: 'Healthcare', compromisedData: '' }), 'Medium');
    assert.equal(severity({ type: 'Incident', text: 'data breach at clinic', count: 500, sectorCategory: 'Healthcare', compromisedData: 'Names' }), 'High');
    assert.equal(severity({ type: 'Incident', text: 'data breach at clinic', count: 500, sectorCategory: 'Retail & Consumer', compromisedData: '' }), 'Medium');
    assert.equal(severity({ type: 'Incident', text: 'data breach at bank', count: 1500, sectorCategory: 'Finance & Insurance', compromisedData: '' }), 'High');
    assert.equal(breachType('Ransomware locks servers'), 'Ransomware');
  });
});

describe('archive & deduplication', () => {
  const now = Date.parse('2026-12-07T08:00:00Z');

  it('normalises feed items, skips undated/old items, and drops echo Google News snippets', () => {
    const feed = { name: 'Google News (EN)', aggregator: true };
    assert.deepEqual(normaliseFeedItem({ title: 'No date', link: 'https://a.com' }, feed, { now }), { skip: 'undated' });
    assert.deepEqual(
      normaliseFeedItem({ title: 'Too old', link: 'https://a.com', isoDate: '2026-11-01T00:00:00Z' }, feed, { now, lookbackDays: 7 }),
      { skip: 'old' }
    );

    const ok = normaliseFeedItem({
      title: 'Manulife hit by cyberattack - - IT PRO Magazine',
      link: 'https://example.com/1',
      isoDate: '2026-12-06T10:00:00Z',
      source: { _: '- IT PRO Magazine' },
      contentSnippet: 'Manulife hit by cyberattack  - IT PRO Magazine'
    }, feed, { now });

    assert.equal(ok.item.title, 'Manulife hit by cyberattack');
    assert.equal(ok.item.source, 'IT PRO Magazine');
    assert.equal(ok.item.summary, '');
  });

  it('migrates legacy items into ISO format without within90Days/criticality', () => {
    const m = migrateLegacy({
      title: 'Old breach',
      link: 'https://example.com/old',
      date: '2025-01-01T00:00:00Z',
      criticality: 'High',
      within90Days: 'Yes'
    });
    assert.equal(m.publishedAt, '2025-01-01T00:00:00.000Z');
    assert.equal(m.severity, 'High');
    assert.equal(m.date, undefined);
    assert.equal(m.criticality, undefined);
    assert.equal(m.within90Days, undefined);
    assert.ok(m.id);
  });

  it('deduplicates by link, CJK similarity, same organisation, and bilingual aliases without mutating inputs or capping at 100', () => {
    const baseArchive = Array.from({ length: 120 }, (_, idx) => ({
      id: `item-${idx}`,
      publishedAt: new Date(now - (idx + 10) * DAY_MS).toISOString(),
      title: `Legacy event ${idx}`,
      link: `https://example.com/${idx}`,
      source: 'Archive',
      status: 'Unverified'
    }));
    const snapshot = JSON.stringify(baseArchive);

    const c1 = {
      id: makeId('https://news.com/wsd-1'),
      publishedAt: '2026-12-05T10:00:00Z',
      title: '香港水務署電子申請系統被黑客入侵 涉1400名系統用戶',
      link: 'https://news.com/wsd-1',
      source: 'HKCNA',
      summary: ''
    };
    const c2 = {
      id: makeId('https://news.com/wsd-2'),
      publishedAt: '2026-12-05T12:00:00Z',
      title: 'WSD reports information security incident',
      link: 'https://news.com/wsd-2',
      source: 'HK Government Press Releases',
      summary: 'illegal access through hacking to an e-Application System'
    };
    const c3 = {
      id: makeId('https://news.com/wsd-1?utm_source=rss'),
      publishedAt: '2026-12-05T11:00:00Z',
      title: '香港水務署電子申請系統被黑客入侵 涉1400名系統用戶',
      link: 'https://news.com/wsd-1?utm_source=rss',
      source: 'Mirror',
      summary: ''
    };
    // Neither extracts an organisation, so dedup relies on CJK bigram similarity (>= 0.55)
    const zhA = {
      id: makeId('https://news.com/club-1'),
      publishedAt: '2026-12-05T08:00:00Z',
      title: '網上兜售九龍某會所約5萬名會員私隱',
      link: 'https://news.com/club-1',
      source: 'Source A',
      summary: ''
    };
    const zhB = {
      id: makeId('https://news.com/club-2'),
      publishedAt: '2026-12-05T09:00:00Z',
      title: '疑網上兜售九龍某會所逾5萬名會員資料',
      link: 'https://news.com/club-2',
      source: 'Source B',
      summary: ''
    };
    assert.equal(organisation(zhA.title), '');
    assert.equal(organisation(zhB.title), '');

    const { items, added } = mergeCandidates(baseArchive, [c1, c2, c3, zhA, zhB], { nowIso: new Date(now).toISOString() });
    assert.equal(JSON.stringify(baseArchive), snapshot); // input untouched
    assert.equal(items.length, 122); // 120 + WSD + club (no 100-item cap)
    assert.equal(added.length, 2);

    const wsd = items.find(i => i.id === c1.id);
    assert.equal(wsd.relatedLinks.length, 1);
    assert.equal(wsd.relatedLinks[0].link, c2.link);

    const dup = findDuplicate(c2, [c1]);
    assert.equal(dup?.id, c1.id);

    // Bilingual org alias unification (HKICPA + Manulife)
    assert.equal(canonicalOrg('會計師公會'), canonicalOrg('HKICPA'));
    assert.equal(canonicalOrg('Hong Kong accounting body'), canonicalOrg('香港會計師公會'));
    assert.equal(canonicalOrg('宏利'), canonicalOrg('Manulife'));

    const manulifeZh = {
      id: 'm-zh',
      publishedAt: '2026-12-06T09:00:00Z',
      title: '宏利資料外洩事故 私隱專員公署:涉約6578名經紀及68667名客戶個人資料',
      link: 'https://news.com/manulife-zh'
    };
    const manulifeEn = {
      id: 'm-en',
      publishedAt: '2026-12-07T07:00:00Z',
      title: 'Manulife becomes latest Hong Kong insurer hit by data breach',
      link: 'https://news.com/manulife-en'
    };
    assert.equal(findDuplicate(manulifeEn, [manulifeZh])?.id, 'm-zh');

    // Cross-type dedup guard: Policy / News editorial must NOT swallow a distinct Incident report
    const editorial = {
      id: 'ed1',
      publishedAt: '2026-12-02T13:10:00Z',
      title: 'Editorial: Hong Kong Baptist Hospital breach shows need for mandatory reporting',
      link: 'https://news.com/ed1'
    };
    const incReport = {
      id: 'inc1',
      publishedAt: '2026-12-02T13:44:00Z',
      title: 'Hong Kong Baptist Hospital confirms data breach',
      link: 'https://news.com/inc1'
    };
    assert.equal(findDuplicate(incReport, [editorial]), null);

    // Stale stored type/organisation on non-manual items must be ignored during dedup
    const staleArchiveItem = {
      id: 'stale1',
      publishedAt: '2026-12-05T10:00:00Z',
      title: 'AIA hit by data breach',
      link: 'https://news.com/aia-1',
      type: 'Policy / News',
      organisation: ''
    };
    const freshAia = {
      id: 'aia2',
      publishedAt: '2026-12-05T12:00:00Z',
      title: 'AIA confirms data breach affecting policyholders',
      link: 'https://news.com/aia-2'
    };
    assert.equal(findDuplicate(freshAia, [staleArchiveItem])?.id, 'stale1');
  });

  it('finalises sorted items, applies/reverts overrides without corrupting ids, tracks manual additions, and detects HKCERT citations', () => {
    const feedItem = {
      id: 'feed1',
      publishedAt: '2026-12-04T00:00:00.000Z',
      title: 'Hong Kong Baptist Hospital data breach',
      link: 'https://example.com/baptist',
      source: 'SCMP',
      status: 'Unverified',
      estimatedAffectedCount: null
    };
    const certItems = [{
      publishedAt: '2026-12-05T00:00:00.000Z',
      title: 'Security news: Hong Kong Baptist Hospital data breach investigation'
    }];
    assert.equal(isCitedByHKCERT(feedItem, certItems), true);

    const manualRemoved = {
      id: 'old-manual',
      publishedAt: '2026-12-01T00:00:00.000Z',
      title: 'Removed manual entry',
      link: 'https://example.com/removed',
      source: 'Manual',
      manual: true
    };
    const overrides = {
      overrides: { feed1: { id: 'evil-id', status: 'Verified', estimatedAffectedCount: 500 } },
      additions: [{
        title: 'Manually added breach',
        publishedAt: '2026-12-06T00:00:00.000Z',
        link: 'https://example.com/manual',
        source: 'PCPD'
      }]
    };

    const res1 = finalise([feedItem, manualRemoved], overrides, { certItems });
    assert.equal(res1.length, 2);
    assert.equal(res1[0].title, 'Manually added breach'); // newest first
    assert.equal(res1[1].id, 'feed1'); // override cannot corrupt item ID
    assert.equal(res1[1].status, 'Verified');
    assert.equal(res1[1].estimatedAffectedCount, 500);
    assert.equal(res1[1].severity, 'Medium');
    assert.equal(res1[1].citedByHKCERT, 'Yes');
    assert.equal('hidden' in res1[1], false);

    // Removing an override reverts the field; null derived fields are omitted
    const res2 = finalise(res1, { overrides: {}, additions: overrides.additions }, { certItems });
    assert.equal(res2[1].status, 'Unverified');
    assert.equal('estimatedAffectedCount' in res2[1], false);
  });

  it('promotes direct/official primary links over Google News redirects, sets Official status, and enriches from relatedLinks', () => {
    assert.equal(sourceRank('https://www.info.gov.hk/gia/general/202612/05/P2026120500613.htm'), 1);
    assert.equal(sourceRank('https://www.hkma.gov.hk/eng/news-and-media/press-releases/'), 1);
    assert.equal(sourceRank('https://www.sfc.hk/en/News-and-announcements/Policy-statements'), 1);
    assert.equal(sourceRank('https://news.rthk.hk/rthk/ch/component/k2/1800000.htm'), 2);
    assert.equal(sourceRank('https://news.google.com/rss/articles/CBMi123?oc=5'), 3);

    const gnewsFirst = {
      id: 'gn-wsd',
      publishedAt: '2026-12-05T10:00:00.000Z',
      title: '香港水務署電子申請系統被黑客入侵 涉1400名系統用戶',
      link: 'https://news.google.com/rss/articles/CBMiWSD1?oc=5',
      source: 'www.hkcna.hk',
      status: 'Unverified'
    };
    const govLater = {
      id: makeId('https://www.info.gov.hk/gia/general/202612/05/P2026120500613.htm'),
      publishedAt: '2026-12-05T12:55:48.000Z',
      title: '水務署公布資訊保安事故',
      link: 'https://www.info.gov.hk/gia/general/202612/05/P2026120500613.htm',
      source: '政府新聞公報',
      summary: '水務署公布涉及黑客非法入侵電子申請系統。'
    };

    const { items, added } = mergeCandidates([gnewsFirst], [govLater], { nowIso: new Date(now).toISOString() });
    assert.equal(added.length, 0);
    assert.equal(items.length, 1);
    assert.equal(items[0].id, 'gn-wsd'); // keeps stable existing ID
    assert.equal(items[0].publishedAt, '2026-12-05T10:00:00.000Z'); // keeps earliest timestamp
    assert.equal(items[0].link, govLater.link); // promoted to official URL
    assert.equal(items[0].source, '政府新聞公報');
    assert.equal(items[0].relatedLinks.length, 1);
    assert.equal(items[0].relatedLinks[0].link, gnewsFirst.link);

    const broadwayEn = {
      id: 'bw-1',
      publishedAt: '2026-12-07T13:52:00.000Z',
      title: 'Broadway Circuit cyberattack affects 30,000 members',
      link: 'https://news.rthk.hk/rthk/en/component/k2/1800001.htm',
      source: 'RTHK',
      relatedLinks: [{
        source: '香港電台',
        title: '百老匯院線受網絡攻擊涉三萬會員電話電郵等 不涉信用卡資料',
        link: 'https://news.rthk.hk/rthk/ch/component/k2/1800002.htm'
      }]
    };

    const finalised = finalise([...items, broadwayEn]);
    const wsdOut = finalised.find(i => i.id === 'gn-wsd');
    const bwOut = finalised.find(i => i.id === 'bw-1');

    assert.equal(wsdOut.status, 'Official');
    assert.equal(wsdOut.estimatedAffectedCount, 1400); // enriched from HKCNA relatedLink
    assert.equal(bwOut.status, 'Unverified');
    assert.equal(bwOut.estimatedAffectedCount, 30000);
    assert.equal(bwOut.compromisedData, 'Phone numbers, Email addresses'); // enriched from ZH relatedLink, with 不涉信用卡資料 stripped
    assert.equal(bwOut.severity, 'High');
  });
});

describe('email rendering & sending', () => {
  it('escapes HTML in email body and rejects unsafe links', () => {
    const html = renderEmail([{
      title: '<b>Alert</b>',
      publishedAt: '2026-12-06T08:00:00Z',
      source: 'Test <src>',
      summary: '<img src=x onerror=alert(1)>',
      link: 'javascript:alert(1)',
      type: 'Incident',
      severity: 'High'
    }], { dateLabel: '2026-12-06', siteUrl: 'javascript:evil()' });

    assert.ok(html.includes('&lt;b&gt;Alert&lt;/b&gt;'));
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(!html.includes('javascript:'));
  });

  it('skips sending cleanly when items or SMTP config are missing', async () => {
    assert.equal(await sendDigestEmail([], { dateLabel: '2026-12-06', env: {} }), 'skipped (no new items)');
    assert.equal(await sendDigestEmail([{ title: 'A' }], { dateLabel: '2026-12-06', env: {} }), 'skipped (SMTP_HOST not set)');
    assert.equal(
      await sendDigestEmail([{ title: 'A' }], { dateLabel: '2026-12-06', env: { SMTP_HOST: 'smtp.example.com' } }),
      'skipped (RECIPIENT_EMAIL not set)'
    );
    assert.equal(
      await sendDigestEmail([{ title: 'A' }], {
        dateLabel: '2026-12-06',
        env: { SMTP_HOST: 'smtp.example.com', RECIPIENT_EMAIL: 'to@example.com' }
      }),
      'skipped (SMTP_FROM / SMTP_USER not set)'
    );
  });
});

describe('feed retry', () => {
  it('retries 429 and 5xx errors with exponential backoff and fails fast on 404', async () => {
    const delays = [];
    let attempts429 = 0;
    const ok = await fetchWithRetry(async () => {
      attempts429++;
      if (attempts429 < 3) throw new Error('Status code 429');
      return ['ok'];
    }, { retries: 2, baseDelayMs: 100, sleep: async ms => delays.push(ms) });
    assert.deepEqual(ok, ['ok']);
    assert.equal(attempts429, 3);
    assert.deepEqual(delays, [100, 200]);

    let attempts404 = 0;
    await assert.rejects(
      fetchWithRetry(async () => {
        attempts404++;
        throw new Error('Status code 404');
      }, { retries: 2, baseDelayMs: 100, sleep: async () => {} }),
      /Status code 404/
    );
    assert.equal(attempts404, 1);

    let attemptsAgg = 0;
    const recoveredAgg = await fetchWithRetry(async () => {
      attemptsAgg++;
      if (attemptsAgg === 1) throw new AggregateError([new Error('connect ETIMEDOUT')], '');
      return ['recovered'];
    }, { retries: 2, baseDelayMs: 50, sleep: async () => {} });
    assert.deepEqual(recoveredAgg, ['recovered']);
    assert.equal(attemptsAgg, 2);
  });
});

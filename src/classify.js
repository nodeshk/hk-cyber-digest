import { compileTerms } from './text.js';

// ---------------------------------------------------------------------------
// Known HK organisations & canonical alias map
// ---------------------------------------------------------------------------

const ORG_ALIAS_GROUPS = {
  'water supplies department': ['wsd', 'water supplies department', '水務署', '香港水務署'],
  hkicpa: ['hkicpa', 'hong kong institute of certified public accountants', 'hong kong accounting body', 'accounting body', '會計師公會', '香港會計師公會'],
  manulife: ['manulife', 'manulife hong kong', '宏利', '宏利香港', '宏利保險'],
  'sun life': ['sun life', 'sun life hong kong', '永明金融', '香港永明金融'],
  aia: ['aia', 'aia hong kong', '友邦', '友邦保險', '友邦香港'],
  prudential: ['prudential', 'prudential hong kong', '保誠', '保誠保險'],
  octopus: ['octopus', 'octopus cards', '八達通', '香港八達通'],
  hkmu: ['hkmu', 'hong kong metropolitan university', 'metropolitan university', '都大', '香港都會大學', '都會大學'],
  hku: ['hku', 'university of hong kong', '港大', '香港大學'],
  cuhk: ['cuhk', 'chinese university of hong kong', '中大', '香港中文大學', '中文大學'],
  hkust: ['hkust', 'hong kong university of science and technology', '科大', '香港科技大學', '科技大學'],
  polyu: ['polyu', 'hong kong polytechnic university', '理大', '香港理工大學', '理工大學'],
  cityu: ['cityu', 'city university of hong kong', '城大', '香港城市大學', '城市大學'],
  hkbu: ['hkbu', 'hong kong baptist university', '浸大', '香港浸會大學', '浸會大學'],
  hksyu: ['hksyu', 'shue yan university', 'hong kong shue yan university', '樹仁大學', '香港樹仁大學', '仁大'],
  'hong kong baptist hospital': ['hong kong baptist hospital', 'baptist hospital', '浸會醫院', '香港浸會醫院', '浸信會醫院', '香港浸信會醫院', '浸醫'],
  'hong kong adventist hospital': ['hong kong adventist hospital', 'adventist hospital', '港安醫院', '香港港安醫院'],
  'hospital authority': ['hospital authority', '醫管局', '醫院管理局'],
  'luk fook': ['luk fook', 'lukfook', 'luk fook jewellery', '六福', '六福珠寶', '六福集團'],
  'hong kong disneyland': ['hong kong disneyland', 'disneyland', '香港迪士尼', '迪士尼', '香港迪士尼樂園'],
  'broadway circuit': ['broadway circuit', 'broadway cinema', '百老匯院線', '百老匯戲院'],
  urbtix: ['urbtix', '城市售票網'],
  lcsd: ['lcsd', 'leisure and cultural services department', '康文署', '康樂及文化事務署'],
  smartplay: ['smartplay', '康體通'],
  'standard chartered': ['standard chartered', 'standard chartered hong kong', '渣打', '渣打銀行'],
  bupa: ['bupa', 'bupa hong kong', '保柏', '保柏香港'],
  onedegree: ['onedegree'],
  zurich: ['zurich', 'zurich hong kong', '蘇黎世', '蘇黎世保險'],
  aeon: ['aeon', 'aeon credit', 'aeon信貸財務'],
  'gleneagles hospital': ['gleneagles', 'gleneagles hospital', '港怡醫院'],
  yoho: ['yoho', '友和', '友和香港'],
  sogo: ['sogo', '崇光', '崇光百貨'],
  'hong kong airlines': ['hong kong airlines', 'hk airlines', '香港航空'],
  cyberport: ['cyberport', '數碼港', '香港數碼港'],
  'consumer council': ['consumer council', '消委會', '消費者委員會'],
  'cathay pacific': ['cathay pacific', 'cathay', '國泰', '國泰航空'],
  mtr: ['mtr', 'mtr corporation', 'mtrc', '港鐵', '港鐵公司'],
  'law society of hong kong': ['law society', 'law society of hong kong', '香港律師會', '律師會'],
  qhms: ['qhms', 'quality healthcare', 'quality healthcare medical services', '卓健醫療', '卓健'],
  hsbc: ['hsbc', 'hsbc hong kong', '滙豐', '匯豐', '滙豐銀行', '匯豐銀行'],
  'hang seng bank': ['hang seng', 'hang seng bank', '恒生', '恒生銀行', '恆生銀行'],
  bochk: ['bochk', 'boc hong kong', 'bank of china (hong kong)', '中銀', '中銀香港'],
  hkjc: ['hkjc', 'jockey club', 'hong kong jockey club', '馬會', '香港賽馬會', '賽馬會'],
  clp: ['clp', 'clp power', '中電', '中華電力'],
  towngas: ['towngas', '煤氣', '香港中華煤氣'],
  hktvmall: ['hktvmall', 'hktv', '香港電視']
};

const ORG_ALIAS_MAP = new Map();
for (const [canon, aliases] of Object.entries(ORG_ALIAS_GROUPS)) {
  ORG_ALIAS_MAP.set(canon, canon);
  for (const alias of aliases) ORG_ALIAS_MAP.set(alias.toLowerCase(), canon);
}

/** Normalise organisation names across EN/ZH aliases for deduplication. */
export function canonicalOrg(raw = '') {
  const norm = String(raw).trim().replace(/\s+/g, ' ').toLowerCase().replace(/^the\s+/, '');
  if (!norm) return '';
  if (ORG_ALIAS_MAP.has(norm)) return ORG_ALIAS_MAP.get(norm);
  if (norm.startsWith('香港') && norm.length > 3) {
    const stripped = norm.slice(2);
    if (ORG_ALIAS_MAP.has(stripped)) return ORG_ALIAS_MAP.get(stripped);
  }
  return norm;
}

// Generic English / non-HK words excluded from geography-less HK entity matching on international feeds.
const AMBIGUOUS_GLOBAL_ALIASES = new Set([
  'accounting body', 'octopus', 'metropolitan university', 'university of hong kong', 'chinese university of hong kong',
  'shue yan university', 'baptist hospital', 'adventist hospital', 'gleneagles', 'disneyland',
  'prudential', 'zurich', 'aeon', 'yoho', 'sogo', 'towngas', 'cathay', 'jockey club',
  'law society', 'consumer council', 'quality healthcare', 'bank of china (hong kong)'
]);

const KNOWN_HK_ORG_TERMS = [...new Set(
  Object.values(ORG_ALIAS_GROUPS)
    .flat()
    .filter(alias => !AMBIGUOUS_GLOBAL_ALIASES.has(alias.toLowerCase()))
)];

const hasKnownHkOrg = compileTerms(KNOWN_HK_ORG_TERMS);

// ---------------------------------------------------------------------------
// Relevance
// ---------------------------------------------------------------------------

const isHongKong = compileTerms([
  'hong kong', 'hongkong', 'hksar', 'hkid', 'pcpd', 'hkcert', 'govcert', 'hkma', 'sfc', 'lcsd', 'kowloon', 'new territories',
  '香港', '本港', '港府', '特區政府', '私隱專員', '私隱公署', '金管局', '證監會', '保監局', '康文署', '港人', '九龍', '新界'
]);

// Unambiguous cyber-incident terms.
const STRONG_CYBER = [
  'data breach', 'data breaches', 'privacy breach', 'security breach', 'personal data breach',
  'exposes data', 'exposed data', 'exposing data', 'breach exposes',
  'cyberattack', 'cyberattacks', 'cyber attack', 'cyber attacks', 'cyber incident', 'cybersecurity incident',
  'hack', 'hacked', 'hacker', 'hackers', 'hacking',
  'ransomware', 'data leak', 'data leaks', 'leaked data', 'phishing', 'malware', 'ddos', 'denial of service',
  'unauthorised access', 'unauthorized access', 'dark web', 'credential stuffing', 'data incident',
  'stolen data', 'exposed data', 'data leakage', 'leakage of personal data',
  '資料外洩', '資料外泄', '數據外洩', '數據外泄', '資料洩露', '資料泄露', '資料洩漏', '資料泄漏',
  '個人資料外洩', '個人資料外泄', '網絡攻擊', '網攻', '網絡安全事故', '黑客', '駭客',
  '勒索軟件', '勒索軟體', '網絡釣魚', '釣魚網站', '釣魚電郵', '釣魚短訊',
  '偽冒網站', '偽冒網址', '虛假網址', '虛假網站',
  '暗網', '惡意軟件', '私隱事故',
  '盜取資料', '系統被入侵', '遭入侵', '入侵系統', '入侵電腦', '阻斷服務攻擊'
];
// Ambiguous on their own ("breach of regulations", "gas leak"), so they only
// count for general/mixed feeds, which must also match Hong Kong or a known HK org.
const WEAK_CYBER = ['breach', 'breaches', 'breached', 'leak', 'leaks', 'leaked', 'compromised', '外洩', '外泄', '洩露', '泄露', '泄漏'];

const isStrongCyber = compileTerms(STRONG_CYBER);
const isCyber = compileTerms([...STRONG_CYBER, ...WEAK_CYBER]);

// Phrases that use cyber words in a non-cyber sense; removed before matching.
const FALSE_FRIENDS = /\b(heart attack|panic attack|shark attack|gas leak|water leak|oil leak|leaking roof|breach of (?:contract|trust|duty|the peace|bail|condition|conditions|licen[cs]e|regulations?|the law|movement restriction|national security|court order|injunction|fiduciary)|hack(?:ed)? to death|life ?hacks?)\b|漏水|氣體洩漏|煤氣洩漏/gi;

export function stripFalseFriends(text = '') {
  return String(text).replace(FALSE_FRIENDS, ' ');
}

const NEGATED_DATA = /(?:不涉及?|並不涉及?|無涉及?|沒有涉及?|未涉及?|不含|(?:並沒有|並無|沒有|無|不|不會)儲存)[^，。；！？、\s]{1,24}|(?:所有)?信用卡交易均?(?:在|經|由)[^，。；！？]{1,20}(?:進行|處理)|重設(?:所有)?(?:受影響)?(?:的)?(?:會員|用戶|系統|帳戶)?密碼|更改新密碼|\breset(?:ting|s)?\s+(?:all\s+|system\s+|account\s+|user\s+|member\s+)?passwords?\b|\b(?:no|without)\s+(?:credit\s+card|payment\s+card|bank\s+account|hkid|id\s+(?:card|numbers?)|identity|password|credentials?|medical|health|personal|sensitive|financial)\b[^.,;]{0,50}|\b(?:no|without)\s+(?!\d)[^.,;:]{1,50}(?:compromised|involved|included|exposed|leaked|accessed|affected|obtained|stored|retained|taken|stolen)\b|\b(?:not|did not|didn't|does not|doesn't|were not|was not|weren't|wasn't)\s+(?:involve|involving|include|including|contain|containing|compromise|compromised|expose|exposed|leak|leaked|access|accessed|affect|affected|obtain|obtained)[^.,;]{0,60}/gi;

export function stripNegatedData(text = '') {
  return String(text).replace(NEGATED_DATA, ' ');
}

/**
 * HK government feeds (`official`) and direct HK local news sections (`hkLocal`)
 * are HK-scoped, so they only need an unambiguous cyber term. Mixed HK portals,
 * tech sites, and international feeds need a cyber term plus an HK term or known HK org.
 */
export function isRelevant({ title = '', summary = '' }, feed = {}) {
  const text = stripFalseFriends(`${title} ${summary}`);
  if (feed.official || feed.hkLocal) return isStrongCyber(text);
  return isCyber(text) && (isHongKong(text) || hasKnownHkOrg(text));
}

// ---------------------------------------------------------------------------
// Event type: an actual incident vs. policy / commentary about incidents
// ---------------------------------------------------------------------------

const incidentMarker = compileTerms([
  'hit by', 'hit in', 'hit amid', 'hack', 'hacked', 'hacking', 'breached', 'data breach', 'data breaches',
  'cyberattack', 'cyberattacks', 'cyber attack', 'cyber attacks',
  'leaked', 'stolen', 'exposes', 'exposed', 'exposing', 'offered for',
  'for sale', 'dark web', 'ransomware attack', 'suffers', 'suffered', 'targeted by', 'confirms', 'discloses',
  'compromised', 'unauthorised access', 'unauthorized access', 'illegal access', 'information security incident',
  'under investigation', 'probe', 'data of', 'data on', 'personal data of',
  '遭', '被入侵', '被黑客', '遭黑客', '非法入侵', '非法存取', '被存取', '被盜取', '外洩', '外泄', '洩露', '泄露', '泄漏',
  '網攻', '遇網攻', '受攻擊', '受網絡攻擊', '偽冒', '虛假網址',
  '暗網', '兜售', '癱瘓', '中招', '資訊保安事故', '網絡安全事故', '資料外洩通報', '遭駭'
]);

const policyMarker = compileTerms([
  'reporting law', 'breach law', 'data law', 'privacy law', 'cybersecurity law', 'new law', 'draft law', 'proposed law',
  'bill', 'legislation', 'legislative', 'consultation', 'plans', 'considers', 'proposal',
  'proposes', 'guidelines', 'guidance', 'regulation', 'regulations', 'mandatory', 'mandate', 'mandates', 'mandating',
  'survey', 'report finds', 'index', 'forum', 'seminar', 'awareness', 'tips', 'opinion', 'editorial', 'warns', 'warning',
  'scam alert', 'calls for', 'put on alert', 'triggers', 'obligations', 'step up', 'urge', 'guard against',
  'seek', 'seeks', 'vulnerability checks', 'subsidised',
  '立法', '條例', '修例', '諮詢', '擬議', '擬推', '擬立法', '擬修例', '強制通報', '通報機制', '議員',
  '建議', '指引', '規例', '調查顯示', '研討會', '提醒', '呼籲', '監管機構', '促銀行', '審視系統',
  '社評', '評論', '專欄', '促請', '敦促', '警示', '示警', '亂象', '外洩潮', '外洩風暴', '頻生',
  '事故增', '防範', '貼士', '個案升', '宗資料外洩'
]);

const strongVictimAction = /(?:hit by|hit in|hit amid|hacked|exposes|exposing|ransomware attack|cyberattack\s+(?:affects|affected|exposes|exposed|hits|leaks|compromises)|information security incident|(?:suffers|suffered|confirms|discloses)\s+(?:a\s+|an\s+|major\s+|massive\s+)?(?:data\s+breach|cyber\s*attack|ransomware|hack|security\s+incident|data\s+leak)|reports?\s+(?:a\s+|an\s+|data\s+)?breach|再有.{1,10}(?:資料外洩|資料外泄|被入侵|遭黑客)|又一.{1,10}(?:資料外洩|資料外泄|被入侵|遭黑客)|遭黑客|被黑客|被入侵|遭網絡攻擊|受網絡攻擊|遇網攻|資料外洩通報|公布資訊保安事故)/i;

const ROUNDUP_OR_ADVISORY = /社評|評論|專欄|Editorial|Opinion|個案升|亂象|(?:外洩|外泄|攻擊)(?:潮|風暴)|頻生|事故增|\d+宗(?:個人)?資料(?:外洩|外泄)|\d+招|私隱專員(?:[\u3400-\u9fff]{2,4})?(?:指|稱|提醒|呼籲|揭)|這一個月|過去(?:一|兩|三|\d+)個月|累計|盤點|一覽|懶人包|須補齊|應加強|防線|接連(?:外洩|外泄)|(?:至少|最少)\s*\d+\s*(?:間|家|所|個)?(?:公私營)?(?:機構|企業|公司|保險公司|銀行|醫院|大學|商戶)|to improve cybersecurity|專家：|若受攻擊|籲提防偽冒|提防偽冒|\b(?:evening|morning|noon|nightly|main)\s+news\b|\bnews\s+(?:bulletin|roundup)\b|我們為何|為何還在|聯防堵|試點測試/i;
const MULTI_VICTIM_EN = /\bat least\s+(?:[2-9]|\d{2,}|two|three|four|five|six|seven|eight|nine|ten)\s+(?:hong kong\s+)?(?:insurers|banks|companies|firms|organisations|organizations|hospitals|institutions)\b/i;
const SCAM_ADVISORY_EN = /urge public to guard against scams|scams and frauds following data breaches/i;

export function eventType({ title = '', summary = '' }) {
  const t = stripFalseFriends(title);
  const text = stripFalseFriends(`${title} ${summary}`);
  if (ROUNDUP_OR_ADVISORY.test(t) || MULTI_VICTIM_EN.test(t) || SCAM_ADVISORY_EN.test(t)) {
    return 'Policy / News';
  }
  if (policyMarker(t) && !strongVictimAction.test(t)) return 'Policy / News';
  return incidentMarker(text) ? 'Incident' : 'Policy / News';
}

// ---------------------------------------------------------------------------
// Enrichment (best-effort heuristics; curate via data/overrides.json)
// ---------------------------------------------------------------------------

const BREACH_TYPES = [
  ['Ransomware', ['ransomware', '勒索軟件', '勒索軟體', '勒索']],
  ['Phishing / Scam', ['phishing', 'smishing', 'fake website', 'fraudulent website', '釣魚', '偽冒網站', '偽冒網址', '虛假網站', '虛假網址', '偽冒']],
  ['DDoS', ['ddos', 'denial of service', '阻斷服務', '癱瘓']],
  ['Malware', ['malware', 'trojan', 'spyware', '惡意軟件', '木馬']],
  ['Data leak / exposure', ['data leak', 'leaked', 'leak', 'exposed', 'misconfigured', 'dark web', 'for sale', '外洩', '外泄', '洩露', '泄露', '泄漏', '暗網', '兜售']],
  ['Hacking / unauthorised access', ['hack', 'hacked', 'hacker', 'hackers', 'hacking', 'unauthorised access', 'unauthorized access', 'compromised', 'breached', 'cyberattack', 'cyber attack', '黑客', '駭客', '入侵', '網絡攻擊', '網攻', '受攻擊', '受網絡攻擊']]
].map(([label, terms]) => [label, compileTerms(terms)]);

export function breachType(text) {
  const s = stripFalseFriends(text);
  const found = BREACH_TYPES.filter(([, match]) => match(s)).map(([label]) => label);
  return found.slice(0, 2).join(', ');
}

// Order matters: more specific sectors first (e.g. "Hospital Authority" is Healthcare, not Government).
const SECTORS = [
  ['Healthcare', 'Hospital / clinic', ['hospital', 'hospitals', 'clinic', 'clinics', 'hospital authority', '醫院', '醫管局', '診所']],
  ['Healthcare', 'Health services', ['medical', 'ehealth', 'health', 'patients', 'laboratory', '醫療', '病人', '化驗']],
  ['Finance & Insurance', 'Insurance', ['insurance', 'insurer', 'manulife', 'aia', 'prudential', 'fwd', 'onedegree', 'zurich', 'bupa', '宏利', '永明', '友邦', '保誠', '保柏', '蘇黎世', '保險']],
  ['Finance & Insurance', 'Banking', ['bank', 'banks', 'hsbc', 'hang seng bank', 'boc hong kong', 'standard chartered', 'hkma', 'monetary authority', '銀行', '渣打', '金管局']],
  ['Finance & Insurance', 'Financial services', ['financial', '金融', '金管']],
  ['Finance & Insurance', 'Payments', ['octopus', 'alipay', 'payme', 'wechat pay', '八達通']],
  ['Finance & Insurance', 'Securities / virtual assets', ['securities', 'brokerage', 'broker', 'crypto', 'cryptocurrency', 'virtual asset', 'exchange platform', 'sfc', '證券', '證監會', '加密貨幣', '虛擬資產']],
  ['Education', 'Higher education', ['university', 'universities', 'polytechnic', 'college', 'hku', 'cuhk', 'hkust', 'polyu', 'cityu', 'hkbu', 'hkmu', 'lingnan', 'eduhk', 'vtc', '大學', '理大', '城大', '浸大', '都大', '嶺大', '教大', '科大', '中大', '港大', '學院', '職訓局']],
  ['Education', 'Schools', ['school', 'schools', 'kindergarten', '學校', '中學', '小學', '幼稚園']],
  ['Professional bodies & NGOs', 'Professional body', ['institute', 'accountants', 'accounting body', 'law society', 'professional body', '公會', '學會']],
  ['Professional bodies & NGOs', 'NGO / charity', ['ngo', 'charity', 'non-profit', 'nonprofit', 'association', 'foundation', '慈善', '社福', '協會', '基金會']],
  ['Government & Public', 'Government', ['government', 'department', 'bureau', 'legco', 'legislative council', 'police', 'council', 'consumer council', 'cyberport', 'wsd', 'water supplies department', 'lcsd', 'urbtix', 'smartplay', '政府', '部門', '警方', '立法會', '消委會', '數碼港', '水務署', '康文署', '城市售票網', '康體通']],
  ['Transport & Logistics', 'Transport', ['airline', 'airport', 'cathay', 'mtr', 'logistics', 'shipping', 'courier', '航空', '國泰', '機管局', '港鐵', '物流', '速遞']],
  ['Telecom & Technology', 'Telecom / IT', ['telecom', 'telecommunications', 'mobile operator', 'isp', 'software', 'cloud', 'app', '電訊', '電訊商', '軟件公司', '科技公司', '資訊科技', '應用程式']],
  ['Utilities & Energy', 'Utilities', ['clp', 'hk electric', 'towngas', 'power company', 'electricity', 'water supplies', 'wsd', '中電', '港燈', '煤氣', '水務署']],
  ['Retail & Consumer', 'Retail / e-commerce', ['retail', 'retailer', 'shop', 'store', 'e-commerce', 'online shopping', 'supermarket', 'brand', '零售', '網購', '商戶', '超市']],
  ['Hospitality & Leisure', 'Hospitality / travel', ['hotel', 'hotels', 'travel agency', 'travel agent', 'gym', 'fitness', 'restaurant', 'cinema', 'cinemas', 'broadway circuit', 'disneyland', '酒店', '旅行社', '健身', '餐廳', '院線', '戲院', '迪士尼']]
].map(([sector, sub, terms]) => ({ sector, sub, match: compileTerms(terms) }));

const SECTOR_NOISE = /(?:under|launches?|launched|opens?|opened)\s+(?:a\s+)?(?:health\s+department|department\s+of\s+health|police|government|regulatory)\s+(?:probe|investigation)|(?:reported|reports?|reporting)\s+(?:the\s+\w+\s+)?to\s+(?:the\s+)?police|已報警|向警方報案|警方調查|交警方跟進|保險箱/gi;

function stripSectorNoise(text = '') {
  return String(text).replace(SECTOR_NOISE, ' ');
}

function matchSectors(text = '') {
  const hits = [];
  for (const rule of SECTORS) {
    if (rule.match(text) && !hits.some(h => h.sector === rule.sector)) hits.push(rule);
    if (hits.length === 2) break;
  }
  return hits;
}

function formatSectors(hits) {
  return {
    sectorCategory: hits.map(h => h.sector).join(', '),
    industrySubCategory: hits.map(h => h.sub).join(', ')
  };
}

export function sector(text, { org = '', title = '' } = {}) {
  if (org) {
    const hits = matchSectors(stripSectorNoise(org));
    if (hits.length) return formatSectors(hits);
  }
  if (title) {
    const primary = String(title).split(/專家指|私隱專員/)[0];
    for (const part of [primary, title]) {
      const hits = matchSectors(stripSectorNoise(part));
      if (hits.length) return formatSectors(hits);
    }
  }
  return formatSectors(matchSectors(stripSectorNoise(text)));
}

const DATA_FIELDS = [
  ['HKID numbers', ['hkid', 'identity card', 'id card', 'id numbers', '身份證', '身分證']],
  ['Names', ['names', 'name', '姓名']],
  ['Phone numbers', ['phone', 'phone numbers', 'mobile numbers', 'telephone', '電話']],
  ['Email addresses', ['email', 'emails', 'email addresses', '電郵']],
  ['Addresses', ['address', 'addresses', 'home addresses', '地址']],
  ['Dates of birth', ['date of birth', 'dates of birth', 'birthdates', '出生日期', '生日']],
  ['Passport details', ['passport', 'passports', '護照']],
  ['Payment card data', ['credit card', 'credit cards', 'card numbers', 'payment card', '信用卡']],
  ['Bank account details', ['bank account', 'bank accounts', 'account numbers', '銀行戶口', '銀行賬戶']],
  ['Medical records', ['medical records', 'health records', 'patient data', 'patient records', '病歷', '醫療紀錄', '醫療記錄']],
  ['Credentials', ['password', 'passwords', 'credentials', 'login details', '密碼', '登入資料']]
].map(([label, terms]) => [label, compileTerms(terms)]);

export function compromisedData(text) {
  const cleaned = stripNegatedData(text);
  return DATA_FIELDS.filter(([, match]) => match(cleaned)).map(([label]) => label).join(', ');
}

const EN_UNITS = { million: 1e6, m: 1e6, thousand: 1e3, k: 1e3 };
const ZH_UNITS = { 千: 1e3, 萬: 1e4, 万: 1e4, 億: 1e8 };
const ZH_DIGITS = { 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const COUNT_CONJUNCTION = /^\s*(?:,|and|&|plus|以及|及|與|和|、)\s*(?:約|逾|近|超過|about|over|nearly|more than)?\s*$/i;

function parseZhDigits(str = '') {
  if (str === '十') return 10;
  if (str.includes('十')) {
    const [tens, ones] = str.split('十');
    if ((tens && !(tens in ZH_DIGITS)) || (ones && !(ones in ZH_DIGITS))) return NaN;
    const t = tens ? ZH_DIGITS[tens] : 1;
    const o = ones ? ZH_DIGITS[ones] : 0;
    return t * 10 + o;
  }
  return str.length === 1 && str in ZH_DIGITS ? ZH_DIGITS[str] : NaN;
}

/** Extract the largest "N people/customers/records" style count (summing conjoined groups), or null. */
export function affectedCount(text = '') {
  const s = String(text);
  const rawSpans = [];
  const enA = /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(million|thousand|m|k)?\s+(?:[a-z-]+\s+){0,2}?(?:people|persons|customers|clients|users|members|patients|students|individuals|records|accounts|staff|employees|applicants|policyholders|citizens|residents)\b/gi;
  const enB = /\b(?:data|details|information|records)\s+(?:on|of|from)\s+(?:about\s+|over\s+|more than\s+|nearly\s+|some\s+)?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(million|thousand|m|k)?\b/gi;
  const zh = /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(千|萬|万|億)?\s*(?:名|個|位|條|筆)?[\u3400-\u9fff]{0,2}?(?:人|客戶|用戶|會員|病人|學生|市民|紀錄|記錄|帳戶|賬戶|戶口|員工|申請人|經紀)/g;
  const zhNum = /([一二兩三四五六七八九十]{1,3})\s*(千|萬|万|億)\s*(?:名|個|位|條|筆)?[\u3400-\u9fff]{0,2}?(?:人|客戶|用戶|會員|病人|學生|市民|紀錄|記錄|帳戶|賬戶|戶口|員工|申請人|經紀)/g;

  for (const re of [enA, enB]) {
    for (const m of s.matchAll(re)) {
      const value = parseFloat(m[1].replace(/,/g, '')) * (EN_UNITS[(m[2] || '').toLowerCase()] || 1);
      if (Number.isFinite(value)) rawSpans.push({ start: m.index, end: m.index + m[0].length, value });
    }
  }
  for (const m of s.matchAll(zh)) {
    const value = parseFloat(m[1].replace(/,/g, '')) * (ZH_UNITS[m[2]] || 1);
    if (Number.isFinite(value)) rawSpans.push({ start: m.index, end: m.index + m[0].length, value });
  }
  for (const m of s.matchAll(zhNum)) {
    const num = parseZhDigits(m[1]);
    const value = num * (ZH_UNITS[m[2]] || 1);
    if (Number.isFinite(value)) rawSpans.push({ start: m.index, end: m.index + m[0].length, value });
  }
  if (!rawSpans.length) return null;

  rawSpans.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const merged = [];
  for (const cur of rawSpans) {
    const prev = merged[merged.length - 1];
    if (prev && cur.start < prev.end) {
      prev.end = Math.max(prev.end, cur.end);
      prev.value = Math.max(prev.value, cur.value);
    } else {
      merged.push({ ...cur });
    }
  }

  const counts = [];
  let runSum = 0;
  for (let i = 0; i < merged.length; i++) {
    const cur = merged[i];
    const prev = merged[i - 1];
    if (prev && COUNT_CONJUNCTION.test(s.slice(prev.end, cur.start))) {
      runSum += cur.value;
    } else {
      runSum = cur.value;
    }
    counts.push(cur.value, runSum);
  }
  const plausible = counts.filter(n => Number.isFinite(n) && n >= 10 && n < 1e10);
  return plausible.length ? Math.round(Math.max(...plausible)) : null;
}

const HAN_CHAR = /[\u3400-\u9fff\uf900-\ufaff]/;
const KNOWN_ORG_MATCHERS = Object.entries(ORG_ALIAS_GROUPS).map(([canon, aliases]) => {
  const usable = aliases
    .filter(a => !AMBIGUOUS_GLOBAL_ALIASES.has(a.toLowerCase()))
    .sort((a, b) => b.length - a.length);
  const parts = usable.map(a => {
    const esc = a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s-]+');
    return HAN_CHAR.test(a) ? esc : `(?<![a-z0-9])${esc}(?![a-z0-9])`;
  });
  return { canon, re: new RegExp(parts.join('|'), 'i') };
});

function findSingleKnownOrg(subject) {
  const matches = [];
  for (const { canon, re } of KNOWN_ORG_MATCHERS) {
    const m = subject.match(re);
    if (m) matches.push({ canon, text: m[0] });
    if (matches.length > 1) return '';
  }
  return matches.length === 1 ? cleanOrg(matches[0].text) : '';
}

const GENERIC_ORG_EN = /^(?:hong kong$|hong kong (?:government|police|public|residents?|citizens?|officials?|plans|considers|calls|right|cyber|monetary|retailer|to)\b|hackers?\b|police\b|report\b|experts?\b|government\b|officials?\b|at least\b|suspected\b|alleged\b|a\b|an\b|the$|why\b|how\b|what\b|more\b|over\b|data\b|cyber\b|scam\b|editorial\b|opinion\b)/i;
const GENERIC_THE_PREFIX = /^the\s+(?:city|territory|firm|company|insurer|bank|hospital|university|school|agency|department|regulator|authority|group|body|sector|industry|latest|breach|hack|attack|leak|incident)\b/i;
const EN_CLAUSE_NOISE = /\b(?:outage|exceeded|after|before|following|raising|prompts?|sparks?|amid)\b/i;
const GENERIC_ORG_ZH = /^(?:香港$|(?:香港)?(?:本港|個人|全民|警方|政府|專家|私隱專員|私隱公署|機構|企業|最新|最近|至少|最少|疑|單月|上千|日本|新加坡|再有|又一|多家|多間|有保險公司|保險公司|\d+)|大學$)/;
const ZH_ORG_JUNK = /(?:模擬|演習|之後|以後|後$|前$|時$|中$|期間|發生|出現|揭發|宣布|宣佈|表示|指|稱|公布|公佈|接獲|發現|證實|承認|回應|遭|被|疑|再有|又一|有多|至少|最少|約|逾|近|超過|網絡攻擊|網攻|黑客|駭客|資料外洩|資料外泄|外洩|外泄|洩露|泄露|泄漏|入侵|勒索|詐騙|危機|事件|事故|風暴)/;
const CATEGORY_PREFIX = /^(?:(?:個人)?資料(?:外洩|外泄)|黑客入侵|網絡攻擊|網安危機揭秘|社評摘要|私隱事故|Editorial|Opinion|Scam alert)\s*[｜|︱丨│:：]\s*/i;
const ZH_ORG_SUFFIX = /(?:部分)?(?:會員系統|電子申請系統|資訊系統|電腦系統|應用程式|網上系統|票務分銷鏈|系統|網站|伺服器|電郵系統|網上平台|平台|電子申請)$/g;
const ZH_ORG_MODIFIER = /(?:有|涉|疑|或|上周|上月|昨日|今日|日前|最新|再度|兩度通報?|醫生交表程式|\d+個)+$/;

function isInvalidOrg(c) {
  if (c.length < 2) return true;
  if (c.split(/\s+/).length > 7 || EN_CLAUSE_NOISE.test(c)) return true;
  if (GENERIC_ORG_EN.test(c) || GENERIC_THE_PREFIX.test(c)) return true;
  if (/^the\s+/i.test(c) && GENERIC_ORG_EN.test(c.replace(/^the\s+/i, ''))) return true;
  if (GENERIC_ORG_ZH.test(c) || ZH_ORG_JUNK.test(c)) return true;
  return false;
}

function cleanOrg(raw) {
  let s = String(raw)
    .replace(/^["“”「」『』\s]+|["“”「」『』\s]+$/g, '')
    .replace(/['’]s$/, '')
    .trim();
  for (let i = 0; i < 3; i++) {
    const next = s.replace(ZH_ORG_SUFFIX, '').replace(ZH_ORG_MODIFIER, '').trim();
    if (next === s) break;
    s = next;
  }
  return s;
}

/** Conservative organisation guess from the headline; returns '' when unsure. */
export function organisation(title = '') {
  const t = String(title)
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/^【[^】]{1,12}】\s*/, '')
    .replace(CATEGORY_PREFIX, '')
    .trim();

  const enLatest = t.match(/^(.{2,45}?)\s+(?:becomes?\s+)?(?:the\s+)?latest\b/i);
  if (enLatest) {
    const c = cleanOrg(enLatest[1]);
    if (!isInvalidOrg(c)) return c;
  }

  const en = t.match(/^(.{2,65}?)\s+(?:hit by|hit in|hit amid|hacked|hack\b|cyberattack\b|affects\b|detects\b|detected\b|suspends\b|suspended\b|data breach\b|suffers|suffered|confirms|discloses|reports?\s+(?:an?\s+)?(?:information security|cyber(?:security)?|data)\s+(?:incident|breach)|probes|investigates|targeted by)\b/i);
  if (en) {
    const c = cleanOrg(en[1]);
    if (!isInvalidOrg(c)) return c;
  }

  const enBreachAt = t.match(/^(?:suspected\s+|alleged\s+)?(?:(?:data\s+)?(?:breach|hack|ransomware\s+attack)|cyber\s*attack)\s+(?:at|on|against)\s+(?:hong kong\s+(?:cinema chain|insurer|bank|hospital|retailer|airline|university|company|firm|operator)\s+)?(.{2,55}?)(?=\s+(?:exposes|exposed|affects|affected|leaks|hits|under|leaves|compromises|compromised)\b|$)/i);
  if (enBreachAt) {
    const c = cleanOrg(enBreachAt[1]);
    if (!isInvalidOrg(c)) return c;
  }

  const enDataAt = t.match(/(?:data|records|details|information)\s+(?:on|of|from)\s+(?:[^,.;:]|,(?=\d)){1,35}?\s+(?:at|from)\s+(.{2,55}?)(?=\s+(?:(?:offered|leaked|exposed|stolen|sold|on\s+dark\s+web|for\s+sale|breached|hacked|hit|compromised)\b|for\s+(?:us|hk)?\$)|$)/i);
  if (enDataAt) {
    const c = cleanOrg(enDataAt[1]);
    if (!isInvalidOrg(c)) return c;
  }

  const zh = t.match(/^(?:疑)?(?:私隱公署接獲)?(?:香港(?=["“「]))?["“「]?([\u3400-\u9fffA-Za-z0-9（）()·・]{2,12}?)["”」]?(?:部分)?(?:會員系統|電子申請系統|資訊系統|電腦系統|應用程式|系統|網站|伺服器|電郵系統|網上平台|平台|票務分銷鏈)?(?:疑)?(?:(?:遭|被)(?:黑客|駭客|網絡攻擊|勒索|入侵|不明人士)|受網絡攻擊|遇網攻|受攻擊)/);
  if (zh) {
    const c = cleanOrg(zh[1]);
    if (!isInvalidOrg(c)) return c;
  }

  const zh2 = t.match(/^(?:疑)?(?:私隱公署接獲)?(?:香港(?=["“「]))?["“「]?([\u3400-\u9fffA-Za-z0-9（）()·・]{2,12}?)["”」]?(?:部分)?(?:會員系統|電子申請系統|資訊系統|電腦系統|應用程式|系統|網站|伺服器|電郵系統|網上平台|平台)?(?:(?:逾|約|近|超過)?\d+(?:,\d{3})*(?:\.\d+)?[千千萬万億]?(?:名|個|位)?[\u3400-\u9fff]{0,4})?(?:個人)?(?:資料外洩|資料外泄|數據外洩|數據外泄|資料暗網兜售|資料遭非法存取|資料被盜|公布資訊保安事故|通報資訊保安事故)/);
  if (zh2) {
    const c = cleanOrg(zh2[1]);
    if (!isInvalidOrg(c)) return c;
  }

  const subjectClause = t.split(/專家指|私隱專員|私隱公署|；|;/)[0];
  if (/模擬|演習/.test(subjectClause)) return '';
  return findSingleKnownOrg(subjectClause);
}

// ---------------------------------------------------------------------------
// Severity
// ---------------------------------------------------------------------------

const highImpact = compileTerms([
  'ransomware', 'hkid', 'identity card', 'medical records', 'patient data', 'credit card', 'bank account',
  '勒索', '身份證', '身分證', '病歷', '醫療紀錄', '醫療記錄', '信用卡', '銀行戶口', '銀行賬戶'
]);
const CRITICAL_SECTORS = ['Healthcare', 'Finance & Insurance', 'Utilities & Energy'];

export function severity({ type, text, count, sectorCategory = '', compromisedData = '' }) {
  if (type !== 'Incident') return 'Low';
  if (highImpact(stripNegatedData(text))) return 'High';
  if (count !== null && count >= 10000) return 'High';
  if (CRITICAL_SECTORS.some(s => sectorCategory.includes(s)) && ((count !== null && count >= 1000) || Boolean(compromisedData))) return 'High';
  return 'Medium';
}

/** Build all derived fields for an item from its title + summary. */
export function classify({ title = '', summary = '' }) {
  const text = stripFalseFriends(`${title} ${summary}`);
  const type = eventType({ title, summary });
  const org = organisation(title);
  const { sectorCategory, industrySubCategory } = sector(text, { org, title });
  const data = type === 'Incident' ? compromisedData(text) : '';
  const count = type === 'Incident' ? affectedCount(text) : null;
  return {
    type,
    organisation: org,
    sectorCategory,
    industrySubCategory,
    breachType: breachType(text),
    compromisedData: data,
    estimatedAffectedCount: count,
    severity: severity({ type, text, count, sectorCategory, compromisedData: data })
  };
}

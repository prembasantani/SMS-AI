/** Spend categories, merchant dictionary and counterparty normalisation. */
import type { Category } from './types';

export const CATEGORIES: Category[] = [
  { id: 'food', name: 'Food & dining', icon: 'fast-food-outline', color: '#F97316' },
  { id: 'groceries', name: 'Groceries', icon: 'cart-outline', color: '#22C55E' },
  { id: 'shopping', name: 'Shopping', icon: 'bag-handle-outline', color: '#EC4899' },
  { id: 'travel', name: 'Travel & transport', icon: 'car-outline', color: '#3B82F6' },
  { id: 'fuel', name: 'Fuel', icon: 'speedometer-outline', color: '#EAB308' },
  { id: 'entertainment', name: 'Entertainment', icon: 'film-outline', color: '#A855F7' },
  { id: 'bills', name: 'Bills & utilities', icon: 'receipt-outline', color: '#0EA5E9' },
  { id: 'recharge', name: 'Recharge', icon: 'phone-portrait-outline', color: '#14B8A6' },
  { id: 'health', name: 'Health', icon: 'medkit-outline', color: '#EF4444' },
  { id: 'education', name: 'Education', icon: 'school-outline', color: '#6366F1' },
  { id: 'rent', name: 'Rent', icon: 'home-outline', color: '#8B5CF6' },
  { id: 'investment', name: 'Investment', icon: 'trending-up-outline', color: '#10B981' },
  { id: 'insurance', name: 'Insurance', icon: 'shield-checkmark-outline', color: '#06B6D4' },
  { id: 'emi', name: 'EMI & loans', icon: 'calendar-outline', color: '#F43F5E' },
  { id: 'person', name: 'People', icon: 'person-outline', color: '#84CC16' },
  { id: 'salary', name: 'Salary', icon: 'briefcase-outline', color: '#16A34A' },
  { id: 'refund', name: 'Refund & cashback', icon: 'return-down-back-outline', color: '#0D9488' },
  { id: 'cash_withdrawal', name: 'Cash withdrawal', icon: 'cash-outline', color: '#78716C' },
  { id: 'transfer', name: 'Transfer', icon: 'swap-horizontal-outline', color: '#64748B' },
  { id: 'other', name: 'Other', icon: 'ellipsis-horizontal-circle-outline', color: '#94A3B8' },
];

export const CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id));

/**
 * Merchant / keyword dictionary. Matched against the cleaned counterparty first, then against the core
 * message text (footers removed). Order matters: the first category whose pattern matches wins, so the
 * more specific entries (Swiggy Instamart before Swiggy) come first.
 */
const DICT: Array<[string, RegExp]> = [
  ['groceries', /\b(?:instamart|bigbasket|big basket|bb ?now|blinkit|grofers|zepto|zeptonow|dmart|d mart|dmart ready|avenue supermarts|reliance fresh|reliance smart|jiomart|smart bazaar|more retail|more supermarket|nature'?s basket|spencers?|ratnadeep|star bazaar|kirana|supermarket|super market|supermart|freshmart|minimart|daily needs|provision|general stores?|grocers?|grocery|groceries|vegetables?|sabzi|fruits?|milk ?basket|dairy|country delight|dunzo daily|licious|freshtohome|easyday|vishal mega mart|hypermarket)\b/i],
  ['food', /\b(?:swiggy|zomato|eatsure|eat ?fit|domino'?s|dominos|pizza ?hut|pizza|pizzeria|mcdonald'?s|mc ?donalds|kfc|burger king|burger|subway|starbucks|coffee|espresso|roasters?|chaayos|chai point|chai|tea ?house|third wave|blue tokai|haldiram'?s?|barbeque nation|behrouz|faasos|box8|wow momo|momos?|shawarma|kebab|paratha|dosa|idli|thali|restaurants?|cafe|caf[eé]|bistro|eatery|dhaba|bakery|bakers|patisserie|sweets|biryani|kitchen|food(?:s|court)?|fast food|ice ?cream|gelato|dessert|cake|pastry|juice|tea stall|canteen|mess|tiffin|eats?|dine|dining|bar & grill|pub|brewery)\b/i],
  ['fuel', /\b(?:petrol|diesel|fuel|hpcl|hp pay|hindustan petroleum|bpcl|bharat petroleum|iocl|indian oil|indianoil|shell|nayara|jio-?bp|filling station|fuel station|service station|petroleum|cng|auto fuels?)\b/i],
  ['travel', /\b(?:uber|ola(?: ?cabs)?|rapido|namma yatri|blusmart|meru|auto ?rickshaw|auto fare|irctc|indian railways?|railways?|rail|train|local train|suburban|uts|confirmtkt|railofy|makemytrip|make my trip|goibibo|cleartrip|yatra|ixigo|easemytrip|redbus|abhibus|chalo|indigo|interglobe|air ?india|vistara|akasa|spicejet|air asia|airasia|metro(?: rail)?|dmrc|bmrcl|mmrda|mmrc|nmrc|kmrl|cmrl|hmrl|fastag|toll|parking|ksrtc|msrtc|tsrtc|apsrtc|gsrtc|upsrtc|rsrtc|hrtc|ktcl|wbtc|best bus|bus ticket|bus pass|bus|tmt|bmtc|nmmt|kdmt|pmpml|dtc|travels|cab|taxi|oyo|airbnb|treebo|fabhotels?|hotel booking)\b/i],
  ['entertainment', /\b(?:bookmyshow|book my show|pvr|inox|cinepolis|carnival cinemas|multiplex|theatre|theater|film|netflix|hotstar|jiohotstar|disney\+?|prime video|amazon prime|primevideo|spotify|gaana|jiosaavn|wynk|sonyliv|sony liv|zee5|jiocinema|apple ?music|apple\.com\/bill|icloud|youtube premium|youtube|google play|play ?store|google ?one|audible|kindle|playstation|steam|xbox|epic games|riot games|valorant|twitch|discord|crunchyroll|mubi|hoichoi|sun nxt|lionsgate|fancode|paytm insider|district by zomato|zomato district|wonderla|imagica|smaaash|timezone|movies?|cinemas?|movie tickets?|show tickets?|concert|gaming|dream11|my11circle)\b/i],
  ['recharge', /\b(?:recharge|prepaid|top ?up plan|jio prepaid|airtel prepaid|vi prepaid|vodafone idea|bsnl prepaid|data pack|talktime)\b/i],
  ['bills', /\b(?:electricity|bescom|msedcl|mahadiscom|tata power|tpddl|adani electricity|bses|torrent power|cesc|tneb|tangedco|kseb|uppcl|pspcl|wbsedcl|apspdcl|water bill|water board|jal board|bwssb|gas bill|indane|hp gas|bharat gas|bharatgas|mahanagar gas|igl|indraprastha gas|gujarat gas|piped gas|lpg|broadband|fibernet|act fibernet|jiofiber|airtel xstream|airtel broadband|hathway|excitel|dth|tata play|tata sky|dish ?tv|d2h|sun direct|postpaid|landline|bill ?desk|billpay|bill payment|utility|maintenance|society|municipal|property tax)\b/i],
  ['health', /\b(?:apollo|pharmacy|pharma|chemist|medical|medicals|medicines?|medplus|netmeds|1mg|tata 1mg|pharmeasy|practo|hospital|clinic|diagnostics?|pathlabs?|lal pathlabs|thyrocare|metropolis|healthians|dental|dentist|doctor|nursing home|aiims|fortis|manipal hospital|max healthcare|narayana|cult\.?fit|cultfit|gym|fitness)\b/i],
  ['education', /\b(?:school|college|university|institute|academy|tuition|coaching|byju'?s|fiitjee|aakash|unacademy|vedantu|physics ?wallah|udemy|coursera|upgrad|simplilearn|great learning|duolingo|exam fee|admission|education|edu|vidyalaya|shiksha|library|textbooks?|bookstore|book ?shop|stationery)\b/i],
  ['rent', /\b(?:rent|nobroker|no broker|house rent|room rent|pg rent|landlord|nestaway|stanza living|zolo)\b/i],
  ['insurance', /\b(?:insurance|lic(?: of india)?|life insurance|hdfc life|icici pru(?:dential)? life|ipru life|sbi life|max life|tata aia|bajaj allianz|star health|niva bupa|care health|hdfc ergo|icici lombard|acko|digit insurance|go digit|policybazaar|premium|policy)\b/i],
  ['investment', /\b(?:zerodha|groww|upstox|angel one|angel broking|kite|coin by zerodha|paytm money|kuvera|indmoney|smallcase|mutual funds?|\bmf\b|sip|nse clearing|indian clearing|iccl|nsccl|bse ltd|cams|kfintech|karvy|nps|ppf|sukanya|fixed deposit|recurring deposit|\bfd\b|\brd\b|gold ?bees|digital gold|safegold|augmont|etf|demat|stocks?|shares|securities)\b/i],
  ['emi', /\b(?:emi|loan|bajaj finance|bajaj finserv|home credit|tata capital|hdb financial|muthoot|manappuram|kreditbee|moneyview|navi|slice|lazypay|simpl|zestmoney|ecs|nach|achdr|ach dr|finance ltd|fincorp|housing finance)\b/i],
  ['shopping', /\b(?:amazon|amzn|flipkart|myntra|ajio|nykaa|meesho|tata ?cliq|snapdeal|croma|reliance digital|vijay sales|decathlon|ikea|lifestyle|westside|pantaloons|shoppers stop|max fashion|h&m|zara|uniqlo|lenskart|firstcry|pepperfry|urban ladder|boat|apple store|samsung|mi store|bata|puma|nike|adidas|trends|mall|retail|fashion|garments|textiles|footwear|electronics|jewell?ers?|tanishq|malabar|kalyan)\b/i],
];

/**
 * Brand and trade words matched as substrings of a VPA handle, where words run together
 * ("meghanafoods@ybl", "pvrinox@axisbank"). Only strings of 4+ letters, so short words cannot collide.
 */
const COMPACT: Array<[string, string[]]> = [
  ['groceries', ['instamart', 'bigbasket', 'blinkit', 'grofers', 'zepto', 'dmart', 'reliancefresh', 'smartbazaar', 'jiomart', 'kirana', 'grocer', 'supermarket', 'supermart', 'freshmart', 'provision', 'vegetable', 'sabzi', 'freshtohome', 'licious', 'countrydelight', 'dairy']],
  ['food', ['swiggy', 'zomato', 'eatsure', 'dominos', 'pizzahut', 'pizza', 'mcdonald', 'burgerking', 'burger', 'starbucks', 'coffee', 'roaster', 'chaayos', 'chaipoint', 'chai', 'haldiram', 'barbeque', 'bbqnation', 'behrouz', 'faasos', 'restaurant', 'tiffin', 'bakery', 'bakers', 'sweets', 'biryani', 'kitchen', 'foods', 'cafe', 'bistro', 'eatery', 'dhaba', 'canteen', 'icecream', 'dessert', 'dosa', 'thali', 'momo']],
  ['fuel', ['petrol', 'diesel', 'fuel', 'hpcl', 'bpcl', 'iocl', 'indianoil', 'shellindia', 'nayara', 'jiobp', 'petroleum']],
  ['travel', ['^uber', 'olacabs', 'rapido', 'nammayatri', 'blusmart', 'irctc', 'railway', 'confirmtkt', 'railofy', 'makemytrip', 'goibibo', 'cleartrip', 'ixigo', 'easemytrip', 'redbus', 'abhibus', 'chalobus', 'interglobe', 'indigo', 'airindia', 'akasa', 'spicejet', 'dmrc', 'bmrcl', 'mmrda', 'nmrc', 'kmrl', 'cmrl', 'hmrl', 'metro', 'fastag', 'parking', 'travels', 'msrtc', 'ksrtc', 'tsrtc', 'apsrtc']],
  ['entertainment', ['bookmyshow', 'pvrinox', 'pvrcinema', '^inox', 'cinepolis', 'multiplex', 'movie', 'cinema', 'theatre', 'theater', 'concert', 'netflix', 'hotstar', 'jiohotstar', 'disney', 'primevideo', 'spotify', 'gaana', 'jiosaavn', 'sonyliv', 'zee5', 'jiocinema', 'youtube', 'googleplay', 'playstore', 'applemusic', 'audible', 'kindle', 'playstation', '^steam', 'epicgames', 'crunchyroll', 'hoichoi', 'fancode', 'dream11', 'wonderla', 'imagica', 'smaaash']],
  ['recharge', ['recharge', 'prepaid', 'topup']],
  ['bills', ['bescom', 'msedcl', 'tatapower', 'tpddl', 'adanielectric', 'electricity', 'bses', 'torrentpower', 'tneb', 'tangedco', 'kseb', 'uppcl', 'waterboard', 'jalboard', 'bwssb', 'indane', 'hpgas', 'bharatgas', 'mahanagargas', 'fibernet', 'jiofiber', 'hathway', 'excitel', 'tataplay', 'tatasky', 'dishtv', 'postpaid', 'billdesk', 'billpay']],
  ['health', ['apollo', 'pharmacy', 'pharma', 'chemist', 'medical', 'medicine', 'medplus', 'netmeds', 'tata1mg', 'pharmeasy', 'practo', 'hospital', 'clinic', 'diagnostic', 'pathlab', 'thyrocare', 'dental', 'cultfit', 'fitness']],
  ['education', ['school', 'college', 'university', 'institute', 'academy', 'tuition', 'coaching', 'byjus', 'unacademy', 'vedantu', 'physicswallah', 'udemy', 'coursera', 'upgrad', 'fiitjee', 'aakash', 'fees']],
  ['rent', ['nobroker', 'nestaway', 'stanzaliving', 'houserent']],
  ['insurance', ['insurance', 'licindia', 'hdfclife', 'iciciprulife', 'sbilife', 'maxlife', 'tataaia', 'bajajallianz', 'starhealth', 'nivabupa', 'carehealth', 'hdfcergo', 'icicilombard', 'policybazaar']],
  ['investment', ['zerodha', 'groww', 'upstox', 'angelone', 'paytmmoney', 'kuvera', 'indmoney', 'smallcase', 'mutualfund', 'iccl', 'nsccl', 'kfintech', 'camsonline', 'safegold', 'augmont']],
  ['emi', ['bajajfin', 'homecredit', 'tatacapital', 'hdbfin', 'muthoot', 'manappuram', 'kreditbee', 'moneyview', 'lazypay', 'zestmoney']],
  ['shopping', ['amazon', 'flipkart', 'myntra', 'ajio', 'nykaa', 'meesho', 'tatacliq', 'snapdeal', 'croma', 'reliancedigital', 'vijaysales', 'decathlon', 'ikea', 'westside', 'pantaloons', 'shoppersstop', 'lenskart', 'firstcry', 'pepperfry', 'tanishq']],
];

function compactCategory(local: string): string | null {
  const s = local.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (s.length < 4) return null;
  for (const [id, words] of COMPACT)
    for (const w of words) if (w[0] === '^' ? s.startsWith(w.slice(1)) : s.includes(w)) return id;
  return null;
}

const RETAIL = new Set(['shopping', 'food', 'groceries', 'travel', 'entertainment', 'fuel']);
const SALARY_RE = /\b(?:salary|sal\s+(?:for|cr|credit)|sal\/|payroll|stipend|wages)\b/i;
const REFUND_RE = /\b(?:refund(?:ed)?|reversal|reversed|revers(?:ed)?\s+back|credited\s+back|cashback|cash\s*back|chargeback|returned)\b/i;
const INTEREST_RE = /\b(?:interest|int\.?\s*pd|int\s+credit|dividend)\b/i;

export const MERCHANT_SUFFIX_RE =
  /\b(?:ltd|limited|pvt|private|llp|inc|corp(?:oration)?|co|company|services?|technologies|tech|solutions|enterprises?|traders?|stores?|store|mart|shop|retail|india|industries|agency|agencies|hotel|restaurant|cafe|foods?|medicals?|pharmacy|hospital|clinic|motors|auto|centre|center|bazaar|emporium|brothers|bros|sons|associates|payments?|pay|online|digital|station|petroleum|fuels?|travels?|tours|builders?|developers?|constructions?|infra\w*|realty|estates?|properties|logistics|exports?|imports?|foundation|trust|hospitality|ventures?|labs?|systems|networks?|academy|institute|school|college)\b/i;

/** Payment aggregators / opaque merchant prefixes that should fall back to Other rather than People. */
const OPAQUE_MERCHANT_RE =
  /^(?:razorpay|rzp|payu|cashfree|ccavenue|pinelabs|mswipe|instamojo|stripe|paypal|paytmqr|bharatpe|q\d|mab\.|yespay|pos|merchant|upiqr|gpay-?\d|bqr|billdesk|juspay|setu|decentro|zaakpay|airpay|mobikwik|paytm\.s\d|phonepe)/i;

/** Cleaned lowercase key for override lookup: "ZOMATO LTD" / "zomato@hdfcbank" / "RZP*SPOTIFY" -> "zomato" / "spotify". */
export function normalizeCounterparty(name: string): string {
  let s = name.toLowerCase().trim();
  // VPA: keep the local part unless it is just a phone number
  const vpa = /^([a-z0-9._-]+)@([a-z0-9.]+)$/.exec(s);
  if (vpa) {
    s = /^\d{10,12}$/.test(vpa[1].replace(/[.-]/g, '')) ? `${vpa[1]}@${vpa[2]}` : vpa[1];
    s = s.replace(/[._-]+/g, ' ');
  }
  s = s
    .replace(/^(?:upi|pos|ecom|vps|ips|mmt|imps|neft|rtgs|bil|bill|ach|nach|ind|rzp|pay|amz|ggl|apl)[\s/:*-]+/i, '')
    .replace(/\b(?:pvt|private|ltd|limited|llp|inc|india|co|the|m\/s|ms|mr|mrs|miss|dr|shri|smt)\b\.?/g, ' ')
    .replace(/\b(?:www|com|in|net)\b/g, ' ')
    .replace(/[^a-z0-9@ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s;
}

export function dictionaryCategory(text: string): string | null {
  for (const [id, re] of DICT) if (re.test(text)) return id;
  return null;
}

/**
 * Looks like a person (conservative):
 * - phone-number VPA or phone number
 * - 2–4 alphabetic words with no merchant suffix / dictionary hit
 * - separator-joined personal VPA (e.g. "rahul.k@okaxis"), never opaque QR/aggregator handles
 * Bare single tokens without `personHint` (e.g. "GREMY", "RAZORPAY") return false so they fall back to Other.
 */
export function looksLikePerson(cp: string): boolean {
  const s = cp.trim();
  if (/^\d{10}@[a-z0-9.]+$/i.test(s) || /^\+?91?\d{10}$/.test(s)) return true;
  if (s.includes('@')) {
    const l = s.split('@')[0];
    if (compactCategory(l)) return false;
    if (OPAQUE_MERCHANT_RE.test(l)) return false;
    if (/\d/.test(l) && !/^[a-z]+(?:[._][a-z]+)*[._]?\d{1,4}$/i.test(l)) return false;
    const local = l.replace(/[._-]+/g, ' ').replace(/\d+$/, '').trim();
    if (MERCHANT_SUFFIX_RE.test(local) || dictionaryCategory(local)) return false;
    const words = local.split(/\s+/).filter(Boolean);
    return words.length >= 1 && words.length <= 4 && words.every((w) => /^[a-z]{2,}\.?$/i.test(w) || /^[a-z]\.?$/i.test(w));
  }
  const local = s;
  if (OPAQUE_MERCHANT_RE.test(local)) return false;
  if (MERCHANT_SUFFIX_RE.test(local)) return false;
  if (dictionaryCategory(local)) return false;
  const words = local.replace(/\b(?:mr|mrs|ms|miss|shri|smt|kumari)\b\.?/gi, '').trim().split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 4) return false;
  return words.every((w) => /^[a-z]{2,}\.?$/i.test(w) || /^[a-z]\.?$/i.test(w));
}

export interface CategoryContext {
  direction: 'debit' | 'credit';
  counterparty: string | null;
  coreText: string;
  isAtm: boolean;
  isTransfer: boolean;
  /** UPI P2A / P2P marker, or name-only payee */
  personHint: boolean;
  merchantHint: boolean;
}

export function categorize(ctx: CategoryContext, overrides?: Record<string, string>): string {
  if (ctx.counterparty && overrides) {
    const o = overrides[normalizeCounterparty(ctx.counterparty)];
    if (o) return o;
  }
  if (ctx.isAtm) return 'cash_withdrawal';
  if (ctx.isTransfer) return 'transfer';
  if (ctx.direction === 'credit') {
    if (REFUND_RE.test(ctx.coreText)) return 'refund';
    if (SALARY_RE.test(ctx.coreText) || (ctx.counterparty && SALARY_RE.test(ctx.counterparty))) return 'salary';
  }
  const cp = ctx.counterparty ?? '';
  const cpCat = cp ? dictionaryCategory(cp) ?? (cp.includes('@') ? compactCategory(cp.split('@')[0]) : /^\S+$/.test(cp.trim()) ? compactCategory(cp) : null) : null;
  // money coming back from a shop, restaurant or travel site is a refund
  if (cpCat && ctx.direction === 'credit' && RETAIL.has(cpCat)) return 'refund';
  if (cpCat) return cpCat;
  if (ctx.direction === 'credit') {
    if (INTEREST_RE.test(ctx.coreText)) return /dividend/i.test(ctx.coreText) ? 'investment' : 'other';
    if (cp && !ctx.merchantHint && (ctx.personHint || looksLikePerson(cp))) return 'person';
    const bodyCat = dictionaryCategory(ctx.coreText);
    if (bodyCat === 'investment' || bodyCat === 'insurance') return bodyCat;
    return 'other';
  }
  const bodyCat = dictionaryCategory(ctx.coreText);
  if (bodyCat && (!ctx.personHint || RETAIL.has(bodyCat))) return bodyCat;
  if (cp && !ctx.merchantHint && (ctx.personHint || looksLikePerson(cp))) return 'person';
  if (bodyCat) return bodyCat;
  if (ctx.personHint) return 'person';
  return 'other';
}

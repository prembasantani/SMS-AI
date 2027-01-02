/** Sender ids (TRAI DLT headers, phone numbers) and the registry of account issuers and known senders. */
import type { AccountKind } from './types';

export type DltSuffix = 'S' | 'T' | 'P' | 'G';

export interface SenderInfo {
  raw: string;
  /** the 6-ish character DLT header, upper-cased ("HDFCBK"); null for phone numbers */
  header: string | null;
  suffix: DltSuffix | null;
  isPhone: boolean;
  /** 4-6 digit numeric short code */
  isShortCode: boolean;
}

// "VM-HDFCBK", "JD-SBIINB-S", "AX-AMAZON-T", "HDFCBK", "VK-AxisBk"
const DLT_RE = /^(?:[A-Z]{2}[-_])?([A-Z0-9]{3,11})(?:[-_]([STPG]))?$/i;

export function parseSender(address: string): SenderInfo {
  const raw = address.trim();
  const compact = raw.replace(/[\s()-]/g, '');
  if (/^\+?\d{10,14}$/.test(compact)) {
    return { raw, header: null, suffix: null, isPhone: true, isShortCode: false };
  }
  if (/^\d{3,9}$/.test(compact)) {
    return { raw, header: compact, suffix: null, isPhone: false, isShortCode: true };
  }
  const m = DLT_RE.exec(raw);
  if (m) {
    return {
      raw,
      header: m[1].toUpperCase(),
      suffix: m[2] ? (m[2].toUpperCase() as DltSuffix) : null,
      isPhone: false,
      isShortCode: false,
    };
  }
  return { raw, header: raw.toUpperCase().replace(/[^A-Z0-9]/g, '') || null, suffix: null, isPhone: false, isShortCode: false };
}

export interface Issuer {
  id: string;
  name: string;
  kinds: AccountKind[];
  headers: string[];
  /** how the issuer names itself in a body ("HDFC Bank"); must not match its insurance or AMC arms */
  body: RegExp;
  /** UPI / payment app without own accounts in most messages (PhonePe): bank a/c in body belongs to the bank */
  upiApp?: boolean;
  /** how the issuer prints the user's number, for template writers ("XX1234", "XX123" = 3 digits) */
  mask?: string;
}

const b = (re: string) => new RegExp(re, 'i');

export const ISSUERS: Issuer[] = [
  // banks
  { id: 'sbi', name: 'SBI', kinds: ['bank'], headers: ['SBIINB', 'SBIUPI', 'SBIPSG', 'CBSSBI', 'ATMSBI', 'SBIBNK', 'SBISMS', 'SBIN', 'SBYONO', 'SBIOTP', 'SBIDGT'],
    body: b('\\bstate bank of india\\b|\\bSBI\\b(?!\\s*(?:card|credit card|life|general|mf|mutual|securities|cap))') },
  { id: 'hdfc', name: 'HDFC Bank', kinds: ['bank', 'credit_card'], headers: ['HDFCBK', 'HDFCBN', 'HDFCCC', 'HDFCBA', 'HDFCB'], body: b('\\bhdfc\\s*bank\\b') },
  { id: 'icici', name: 'ICICI Bank', kinds: ['bank', 'credit_card'], headers: ['ICICIB', 'ICICIT', 'ICICIO', 'ICICIN', 'ICICBK'], body: b('\\bicici\\s*bank\\b') },
  { id: 'axis', name: 'Axis Bank', kinds: ['bank', 'credit_card'], headers: ['AXISBK', 'AXISMR', 'AXISB', 'AXISCC'], body: b('\\baxis\\s*bank\\b') },
  { id: 'kotak', name: 'Kotak Bank', kinds: ['bank', 'credit_card'], headers: ['KOTAKB', 'KOTAKM', 'KMBANK', 'KOTAK'], body: b('\\bkotak(?:\\s+mahindra)?\\s*bank\\b|\\bkotak\\s*811\\b') },
  { id: 'pnb', name: 'Punjab National Bank', kinds: ['bank', 'credit_card'], headers: ['PNBSMS', 'PUNBNK', 'PNBANK', 'PNBBNK'], body: b('\\bpunjab national bank\\b|\\bPNB\\b(?!\\s*(?:housing|metlife))') },
  { id: 'bob', name: 'Bank of Baroda', kinds: ['bank', 'credit_card'], headers: ['BOBTXN', 'BOBSMS', 'BARODA', 'BOBCRD', 'BOBFIN'], body: b('\\bbank of baroda\\b|\\bBOB\\b|\\bbob financial\\b') },
  { id: 'canara', name: 'Canara Bank', kinds: ['bank', 'credit_card'], headers: ['CANBNK', 'CNRBNK', 'CANARA'], body: b('\\bcanara\\s*bank\\b') },
  { id: 'union', name: 'Union Bank of India', kinds: ['bank', 'credit_card'], headers: ['UNIONB', 'UBISMS', 'UBIBNK', 'UBOI'], body: b('\\bunion bank(?: of india)?\\b') },
  { id: 'idfc', name: 'IDFC FIRST Bank', kinds: ['bank', 'credit_card'], headers: ['IDFCFB', 'IDFCBK', 'IDFCFS'], body: b('\\bidfc\\s*first(?:\\s*bank)?\\b|\\bidfc bank\\b') },
  { id: 'indusind', name: 'IndusInd Bank', kinds: ['bank', 'credit_card'], headers: ['INDUSB', 'INDUSL', 'IBLBNK'], body: b('\\bindusind(?:\\s*bank)?\\b') },
  { id: 'yes', name: 'Yes Bank', kinds: ['bank', 'credit_card'], headers: ['YESBNK', 'YESBKG', 'YBLSMS'], body: b('\\byes\\s*bank\\b') },
  { id: 'rbl', name: 'RBL Bank', kinds: ['bank', 'credit_card'], headers: ['RBLBNK', 'RBLCRD', 'RBLCC'], body: b('\\brbl\\s*bank\\b') },
  { id: 'federal', name: 'Federal Bank', kinds: ['bank', 'credit_card'], headers: ['FEDBNK', 'FEDFIB', 'FEDERL'], body: b('\\bfederal\\s*bank\\b') },
  { id: 'idbi', name: 'IDBI Bank', kinds: ['bank'], headers: ['IDBIBK', 'IDBIBN', 'IDBI'], body: b('\\bidbi\\s*bank\\b') },
  { id: 'au', name: 'AU Small Finance Bank', kinds: ['bank', 'credit_card'], headers: ['AUBANK', 'AUSFBL', 'AUBNK'], body: b('\\bau\\s+(?:small\\s+finance\\s+)?bank\\b') },
  { id: 'boi', name: 'Bank of India', kinds: ['bank'], headers: ['BOIIND', 'BOISMS', 'BOIBNK'], body: b('(?<!state |union |central )\\bbank of india\\b') },
  { id: 'central', name: 'Central Bank of India', kinds: ['bank'], headers: ['CENTBK', 'CBOIBK', 'CBISMS'], body: b('\\bcentral bank of india\\b') },
  { id: 'indianbank', name: 'Indian Bank', kinds: ['bank'], headers: ['INDBNK', 'INDIBK'], body: b('\\bindian bank\\b') },
  { id: 'iob', name: 'Indian Overseas Bank', kinds: ['bank'], headers: ['IOBCHN', 'IOBBNK', 'IOBSMS'], body: b('\\bindian overseas bank\\b|\\bIOB\\b') },
  { id: 'uco', name: 'UCO Bank', kinds: ['bank'], headers: ['UCOBNK', 'UCOBK'], body: b('\\buco\\s*bank\\b') },
  { id: 'bom', name: 'Bank of Maharashtra', kinds: ['bank'], headers: ['MAHABK', 'MAHABN', 'BOMSMS'], body: b('\\bbank of maharashtra\\b') },
  { id: 'hsbc', name: 'HSBC', kinds: ['bank', 'credit_card'], headers: ['HSBCIN', 'HSBCBK'], body: b('\\bhsbc\\b') },
  { id: 'sc', name: 'Standard Chartered', kinds: ['bank', 'credit_card'], headers: ['SCBANK', 'STANCB', 'SCBNK'], body: b('\\bstandard chartered\\b') },
  { id: 'citi', name: 'Citibank', kinds: ['bank', 'credit_card'], headers: ['CITIBK', 'CITIBA'], body: b('\\bciti\\s*bank\\b') },
  { id: 'dbs', name: 'DBS Bank', kinds: ['bank'], headers: ['DBSBNK', 'DBSIND'], body: b('\\bdbs\\s*bank\\b|\\bdigibank\\b') },
  { id: 'csb', name: 'CSB Bank', kinds: ['bank'], headers: ['CSBBNK'], body: b('\\bcsb\\s*bank\\b') },
  { id: 'southindian', name: 'South Indian Bank', kinds: ['bank'], headers: ['SIBSMS', 'SIBANK'], body: b('\\bsouth indian bank\\b') },
  { id: 'kvb', name: 'Karur Vysya Bank', kinds: ['bank'], headers: ['KVBANK', 'KVBSMS'], body: b('\\bkarur vysya\\b|\\bKVB\\b') },
  { id: 'equitas', name: 'Equitas SFB', kinds: ['bank'], headers: ['EQUTAS', 'EQUITS'], body: b('\\bequitas\\b') },
  { id: 'ujjivan', name: 'Ujjivan SFB', kinds: ['bank'], headers: ['UJJIVN'], body: b('\\bujjivan\\b') },
  // co-operative, regional and small banks; DLT headers not verified against the TRAI registry, the body
  // pattern is the fallback for unknown headers
  { id: 'psb', name: 'Punjab & Sind Bank', kinds: ['bank'], headers: ['PSBANK', 'PSBSMS', 'PSBNKG'], body: b('\\bpunjab\\s*(?:&|and)\\s*sind\\s+bank\\b') },
  { id: 'cub', name: 'City Union Bank', kinds: ['bank'], headers: ['CUBANK', 'CUBLTD', 'CUBSMS'], body: b('\\bcity\\s+union\\s+bank\\b') },
  { id: 'dcb', name: 'DCB Bank', kinds: ['bank'], headers: ['DCBBNK', 'DCBANK', 'DCBSMS'], body: b('\\bdcb\\s+bank\\b') },
  { id: 'karnataka', name: 'Karnataka Bank', kinds: ['bank'], headers: ['KBLBNK', 'KTKBNK', 'KBLSMS'], body: b('\\bkarnataka\\s+bank\\b') },
  { id: 'tmb', name: 'Tamilnad Mercantile Bank', kinds: ['bank'], headers: ['TMBANK', 'TMBLTD', 'TMBSMS'], body: b('\\btamilnad\\s+mercantile(?:\\s+bank)?\\b|\\bTMB\\b') },
  { id: 'jkbank', name: 'J&K Bank', kinds: ['bank'], headers: ['JKBANK', 'JKBSMS', 'JKBNKL'], body: b('\\bj\\s*&\\s*k\\s+bank\\b|\\bjammu\\s*(?:&|and)\\s*kashmir\\s+bank\\b') },
  { id: 'jana', name: 'Jana Small Finance Bank', kinds: ['bank'], headers: ['JANABK', 'JSFBNK', 'JANASF'], body: b('\\bjana\\s+(?:small\\s+finance\\s+)?bank\\b') },
  { id: 'ippb', name: 'India Post Payments Bank', kinds: ['bank'], headers: ['IPPBMS', 'IPPBNK', 'IPPBSM'], body: b('\\bindia\\s+post\\s+payments?\\s+bank\\b|\\bIPPB\\b') },
  { id: 'fino', name: 'Fino Payments Bank', kinds: ['bank'], headers: ['FINOBK', 'FINOPB', 'FINOBN'], body: b('\\bfino\\s+(?:payments?\\s+)?bank\\b') },
  { id: 'cosmos', name: 'Cosmos Bank', kinds: ['bank'], headers: ['COSMOS', 'CSMSBK', 'COSBNK'], body: b('\\bcosmos\\s+(?:co-?op(?:erative)?\\.?\\s+)?bank\\b') },
  { id: 'saraswat', name: 'Saraswat Bank', kinds: ['bank'], headers: ['SARSWT', 'SRSWTB', 'SARBNK'], body: b('\\bsaraswat(?:\\s+co-?op(?:erative)?\\.?)?\\s+bank\\b') },
  { id: 'svc', name: 'SVC Bank', kinds: ['bank'], headers: ['SVCBNK', 'SVCBKL', 'SVCSMS'], body: b('\\bsvc\\s+(?:co-?op(?:erative)?\\.?\\s+)?bank\\b') },
  { id: 'tjsb', name: 'TJSB Sahakari Bank', kinds: ['bank'], headers: ['TJSBSB', 'TJSBNK', 'TJSBBK'], body: b('\\btjsb\\b') },
  { id: 'abhyudaya', name: 'Abhyudaya Bank', kinds: ['bank'], headers: ['ABHYBK', 'ABHYDY', 'ABHYUD'], body: b('\\babhyudaya(?:\\s+co-?op(?:erative)?\\.?)?\\s+bank\\b') },
  { id: 'bharatcoop', name: 'Bharat Co-op Bank', kinds: ['bank'], headers: ['BCBMUM', 'BHARTB', 'BHCOOP'], body: b('\\bbharat\\s+co-?op(?:erative)?\\.?\\s+bank\\b') },
  { id: 'kalupur', name: 'Kalupur Bank', kinds: ['bank'], headers: ['KCCBNK', 'KALUPR', 'KALUPB'], body: b('\\bkalupur(?:\\s+commercial)?(?:\\s+co-?op(?:erative)?\\.?)?\\s+bank\\b') },
  { id: 'nkgsb', name: 'NKGSB Bank', kinds: ['bank'], headers: ['NKGSBB', 'NKGSBK', 'NKGSBL'], body: b('\\bnkgsb\\b') },
  { id: 'janataskb', name: 'Janata Sahakari Bank', kinds: ['bank'], headers: ['JSBPUN', 'JSBLTD', 'JANSBK'], body: b('\\bjanata\\s+sahakari\\s+bank\\b') },
  // card-only issuers
  { id: 'sbicard', name: 'SBI Card', kinds: ['credit_card'], headers: ['SBICRD', 'SBICARD', 'SBMCRD', 'SBIPRM', 'SBCARD'], body: b('\\bsbi\\s*card\\b|\\bsbi credit card\\b') },
  { id: 'amex', name: 'American Express', kinds: ['credit_card'], headers: ['AMEXIN', 'AMEX', 'AMEXCC'], body: b('\\bamerican express\\b|\\bamex\\b') },
  { id: 'onecard', name: 'OneCard', kinds: ['credit_card'], headers: ['ONECRD', 'ONECARD'], body: b('\\bonecard\\b') },
  // wallets / payments banks
  { id: 'paytm', name: 'Paytm', kinds: ['wallet', 'bank'], headers: ['PAYTMB', 'IPAYTM', 'PYTMBK', 'PAYTM', 'PYTMPB'], body: b('\\bpaytm(?:\\s+payments\\s+bank)?\\b') },
  { id: 'phonepe', name: 'PhonePe', kinds: ['wallet'], headers: ['PHONPE', 'PHONEPE', 'PHPE'], body: b('\\bphone\\s*pe\\b'), upiApp: true },
  { id: 'amazonpay', name: 'Amazon Pay', kinds: ['wallet'], headers: ['AMZPAY', 'AMAZPY', 'APAYIN'], body: b('\\bamazon\\s*pay\\b(?!\\s*later)') },
  { id: 'mobikwik', name: 'MobiKwik', kinds: ['wallet'], headers: ['MOBIKW', 'MBKWIK', 'MBIKWK'], body: b('\\bmobikwik\\b') },
  { id: 'freecharge', name: 'Freecharge', kinds: ['wallet'], headers: ['FCHRGE', 'FRCHRG', 'FREECH'], body: b('\\bfreecharge\\b') },
  { id: 'airtelpb', name: 'Airtel Payments Bank', kinds: ['bank', 'wallet'], headers: ['AIRBNK', 'AIRPBK', 'APBSMS'], body: b('\\bairtel payments bank\\b') },
  { id: 'nsdlpb', name: 'NSDL Payments Bank', kinds: ['bank'], headers: ['NSDLPB', 'NSDLPY'], body: b('\\bnsdl\\s*payments?\\s*bank\\b|\\bNSDLPB\\b') },
  { id: 'jiopb', name: 'Jio Payments Bank', kinds: ['bank'], headers: ['JIOPBK', 'JIOPB'], body: b('\\bjio payments bank\\b|\\bjpbl\\b') },
  { id: 'olamoney', name: 'Ola Money', kinds: ['wallet'], headers: ['OLAMNY', 'OLAMON'], body: b('\\bola money\\b') },
];

export type SenderRole =
  | 'insurer' | 'lender' | 'telecom' | 'merchant' | 'courier' | 'travel' | 'health' | 'utility'
  | 'broker' | 'govt' | 'ott' | 'food' | 'ride' | 'other';

/** Known senders that are not account issuers. Their messages never create accounts or transactions. */
export interface KnownSender {
  name: string;
  role: SenderRole;
  headers: string[];
}

export const KNOWN_SENDERS: KnownSender[] = [
  { name: 'HDFC Life', role: 'insurer', headers: ['HDFCLI', 'HDFCLF', 'HDFCLIFE', 'HLIFE'] },
  { name: 'HDFC ERGO', role: 'insurer', headers: ['HDFCER', 'HDERGO', 'HDFCGI'] },
  { name: 'ICICI Lombard', role: 'insurer', headers: ['ICICIL', 'ILOMBD', 'ICILOM'] },
  { name: 'ICICI Prudential Life', role: 'insurer', headers: ['IPRULI', 'ICIPRU', 'IPRUMF'] },
  { name: 'SBI Life', role: 'insurer', headers: ['SBILIF', 'SBILFE'] },
  { name: 'SBI General', role: 'insurer', headers: ['SBIGEN', 'SBIGIC'] },
  { name: 'LIC', role: 'insurer', headers: ['LICIND', 'LICHFL', 'LICMSG'] },
  { name: 'Star Health', role: 'insurer', headers: ['STARHL', 'STARHI'] },
  { name: 'Max Life', role: 'insurer', headers: ['MAXLIF'] },
  { name: 'Tata AIA', role: 'insurer', headers: ['TATAAI', 'TAIALI'] },
  { name: 'Bajaj Allianz', role: 'insurer', headers: ['BJAZGI', 'BALICS'] },
  { name: 'Niva Bupa', role: 'insurer', headers: ['NIVABU', 'MAXBPA'] },
  { name: 'Acko', role: 'insurer', headers: ['ACKOIN'] },
  { name: 'Policybazaar', role: 'insurer', headers: ['PLCYBZ', 'POLBAZ'] },
  { name: 'Bajaj Finance', role: 'lender', headers: ['BAJAJF', 'BFLSMS', 'BAJFIN'] },
  { name: 'Home Credit', role: 'lender', headers: ['HOMECR'] },
  { name: 'Tata Capital', role: 'lender', headers: ['TATACP'] },
  { name: 'HDFC Credila', role: 'lender', headers: ['CREDLA'] },
  { name: 'KreditBee', role: 'lender', headers: ['KREDTB', 'KRBEE'] },
  { name: 'Airtel', role: 'telecom', headers: ['AIRTEL', 'AIRTLT', 'ARTLTV', 'AIRXTM'] },
  { name: 'Jio', role: 'telecom', headers: ['JIOINF', 'JIONET', 'MYJIO', 'JIOCOM', 'JIO'] },
  { name: 'Vi', role: 'telecom', headers: ['VICARE', 'VIINFO', 'VIOFFR', 'VFCARE'] },
  { name: 'BSNL', role: 'telecom', headers: ['BSNLIN', 'BSNLMS'] },
  { name: 'Tata Play', role: 'telecom', headers: ['TATAPL', 'TSKYIN'] },
  { name: 'Amazon', role: 'merchant', headers: ['AMAZON', 'AMZNIN', 'AMZSHP'] },
  { name: 'Flipkart', role: 'merchant', headers: ['FLPKRT', 'FLIPKT', 'FKRTIN'] },
  { name: 'Myntra', role: 'merchant', headers: ['MYNTRA'] },
  { name: 'Meesho', role: 'merchant', headers: ['MEESHO'] },
  { name: 'Nykaa', role: 'merchant', headers: ['NYKAAC', 'NYKAA'] },
  { name: 'Ajio', role: 'merchant', headers: ['AJIOIN', 'AJIO'] },
  { name: 'BigBasket', role: 'merchant', headers: ['BIGBKT', 'BGBSKT'] },
  { name: 'Blinkit', role: 'merchant', headers: ['BLINKT', 'GROFRS'] },
  { name: 'Zepto', role: 'merchant', headers: ['ZEPTON', 'ZEPTO'] },
  { name: 'DMart', role: 'merchant', headers: ['DMARTS', 'DMART'] },
  { name: 'Croma', role: 'merchant', headers: ['CROMAR', 'CROMA'] },
  { name: 'Reliance Digital', role: 'merchant', headers: ['RELDIG'] },
  { name: 'Swiggy', role: 'food', headers: ['SWIGGY', 'SWIGGI'] },
  { name: 'Zomato', role: 'food', headers: ['ZOMATO', 'ZOMATA'] },
  { name: "Domino's", role: 'food', headers: ['DOMINO', 'DPIZZA'] },
  { name: 'Uber', role: 'ride', headers: ['UBERIN', 'UBER'] },
  { name: 'Ola', role: 'ride', headers: ['OLACAB', 'OLAAPP'] },
  { name: 'Rapido', role: 'ride', headers: ['RAPIDO', 'RPIDO'] },
  { name: 'Delhivery', role: 'courier', headers: ['DELHVY', 'DLHVRY'] },
  { name: 'Blue Dart', role: 'courier', headers: ['BLUDRT', 'BLUDAR'] },
  { name: 'Ekart', role: 'courier', headers: ['EKARTL', 'EKART'] },
  { name: 'Ecom Express', role: 'courier', headers: ['ECMEXP', 'ECOMEX'] },
  { name: 'Xpressbees', role: 'courier', headers: ['XPRESB', 'XPSBEE'] },
  { name: 'DTDC', role: 'courier', headers: ['DTDCIN', 'DTDCEX'] },
  { name: 'Shadowfax', role: 'courier', headers: ['SHADFX'] },
  { name: 'India Post', role: 'courier', headers: ['INPOST', 'INDPST'] },
  { name: 'IRCTC', role: 'travel', headers: ['IRCTCI', 'IRCTC', 'IRCTCP', 'RLYGOV'] },
  { name: 'IndiGo', role: 'travel', headers: ['INDIGO', 'GOINDI', '6EINDG'] },
  { name: 'Air India', role: 'travel', headers: ['AIRIND', 'AIINDA'] },
  { name: 'Akasa Air', role: 'travel', headers: ['AKASAA', 'AKASAR'] },
  { name: 'SpiceJet', role: 'travel', headers: ['SPJETS', 'SPICEJ'] },
  { name: 'MakeMyTrip', role: 'travel', headers: ['MMTRIP', 'MKMYTR'] },
  { name: 'Goibibo', role: 'travel', headers: ['GOIBIB'] },
  { name: 'Cleartrip', role: 'travel', headers: ['CLRTRP'] },
  { name: 'ixigo', role: 'travel', headers: ['IXIGOO', 'IXIGO'] },
  { name: 'redBus', role: 'travel', headers: ['REDBUS', 'RDBUSS', 'RDBUS'] },
  { name: 'AbhiBus', role: 'travel', headers: ['ABHIBS'] },
  { name: 'FASTag', role: 'travel', headers: ['FSTAG', 'NETCFT', 'FASTAG'] },
  { name: 'Practo', role: 'health', headers: ['PRACTO'] },
  { name: 'Apollo', role: 'health', headers: ['APOLLO', 'APLHSP', 'APL247'] },
  { name: 'Tata 1mg', role: 'health', headers: ['TATA1M', 'ONEMGS'] },
  { name: 'PharmEasy', role: 'health', headers: ['PHRMEZ', 'PHEASY'] },
  { name: 'Lal PathLabs', role: 'health', headers: ['LALPTH', 'DRLALP'] },
  { name: 'BESCOM', role: 'utility', headers: ['BESCOM'] },
  { name: 'MSEDCL', role: 'utility', headers: ['MSEDCL', 'MAHAVT'] },
  { name: 'Tata Power', role: 'utility', headers: ['TPDDL', 'TATAPW'] },
  { name: 'Adani Electricity', role: 'utility', headers: ['ADANIE', 'AEMLSM'] },
  { name: 'BSES', role: 'utility', headers: ['BSESRJ', 'BSESYM'] },
  { name: 'Indane', role: 'utility', headers: ['INDANE', 'IOCLPG'] },
  { name: 'HP Gas', role: 'utility', headers: ['HPGASS', 'HPCLPG'] },
  { name: 'Mahanagar Gas', role: 'utility', headers: ['MGLGAS'] },
  { name: 'ACT Fibernet', role: 'utility', headers: ['ACTFBR', 'ACTNET'] },
  { name: 'CRED', role: 'other', headers: ['CREDIN', 'CREDCL'] },
  { name: 'Zerodha', role: 'broker', headers: ['ZERODH', 'ZRODHA'] },
  { name: 'Groww', role: 'broker', headers: ['GROWWA', 'GROWWI'] },
  { name: 'Upstox', role: 'broker', headers: ['UPSTOX'] },
  { name: 'NSE', role: 'broker', headers: ['NSESMS', 'NSEKYC', 'NSEIND'] },
  { name: 'BSE', role: 'broker', headers: ['BSESMS', 'BSEIND'] },
  { name: 'CDSL', role: 'broker', headers: ['CDSLEV', 'CDSLTX'] },
  { name: 'NSDL', role: 'broker', headers: ['NSDLCA'] },
  { name: 'CAMS', role: 'broker', headers: ['CAMSPL', 'CAMSMF'] },
  { name: 'KFintech', role: 'broker', headers: ['KFINTK', 'KARVYM'] },
  { name: 'UIDAI', role: 'govt', headers: ['UIDAI', 'AADHAR'] },
  { name: 'Income Tax Dept', role: 'govt', headers: ['ITDEPT', 'INCTAX', 'CBDTIT'] },
  { name: 'EPFO', role: 'govt', headers: ['EPFOHO', 'EPFIND'] },
  { name: 'DigiLocker', role: 'govt', headers: ['DGLOCK'] },
  { name: 'Parivahan', role: 'govt', headers: ['VAHAN', 'PARIVH', 'MORTHS'] },
  { name: 'CoWIN', role: 'govt', headers: ['NHPSMS', 'COWIN'] },
  { name: 'Netflix', role: 'ott', headers: ['NETFLX'] },
  { name: 'JioHotstar', role: 'ott', headers: ['HOTSTR', 'JIOHTS'] },
  { name: 'BookMyShow', role: 'ott', headers: ['BMSHOW', 'BKMYSH'] },
  { name: 'PVR INOX', role: 'ott', headers: ['PVRCIN', 'INOXMV'] },
  { name: 'Google', role: 'other', headers: ['GOOGLE', 'GOOGL'] },
  { name: 'WhatsApp', role: 'other', headers: ['WHATSP', 'WAOTP'] },
  { name: 'Uber Eats', role: 'food', headers: ['UBEREA'] },
];

/** Masking styles seen in each issuer's alerts. Templates (src/core/templates.ts) accept all of them. */
const MASK_STYLES: Record<string, string> = {
  sbi: 'X1234, XX1234, XXXXX1234; debit card X1234',
  hdfc: '*1234, **1234, XX1234, xx1234; card 1234 or ending 1234',
  icici: 'XX123 (3 digits) or XX1234; card XX1234, 4xxx1234',
  axis: 'XX1234, "A/c no. XX1234", "Card no. XX1234"',
  kotak: 'X1234, XX1234',
  rbl: 'XXXX1234, XX1234, (1234), "ending 1234"',
  indusind: '2XXXXXX1234, XXXX1234, XX1234',
  yes: 'XX1234, XXXX1234',
  idfc: 'XXXXXXX1234, "ending XX1234"',
  au: 'XX1234',
  federal: 'XX1234',
  pnb: 'XX1234',
  bob: 'XXXXXX1234, ...1234',
  canara: 'XXX123 (3 digits)',
  union: '*1234, XX1234',
  nsdlpb: 'XX1234',
  sbicard: '"ending 1234", xx1234; sometimes no digits',
  amex: '"ending 12345" (5 digits, key keeps the last 4), ** 12345',
  paytm: 'wallet without a number; Payments Bank a/c XX1234',
  amazonpay: 'balance without a number',
  phonepe: 'wallet without a number; bank a/c XX1234 belongs to the named bank',
  mobikwik: 'wallet without a number',
};
for (const i of ISSUERS) if (MASK_STYLES[i.id]) i.mask = MASK_STYLES[i.id];

const issuerByHeader = new Map<string, Issuer>();
for (const i of ISSUERS) for (const h of i.headers) issuerByHeader.set(h, i);
const knownByHeader = new Map<string, KnownSender>();
for (const k of KNOWN_SENDERS) for (const h of k.headers) knownByHeader.set(h, k);

export const ISSUER_BY_ID: Record<string, Issuer> = Object.fromEntries(ISSUERS.map((i) => [i.id, i]));

/** Issuer from the sender header. Exact header first, then a prefix match for 6-char truncations. */
export function issuerFromSender(s: SenderInfo): Issuer | null {
  if (!s.header || s.isShortCode) return null;
  if (knownByHeader.has(s.header)) return null;
  const exact = issuerByHeader.get(s.header);
  if (exact) return exact;
  for (const [h, i] of issuerByHeader) {
    if (h.length >= 5 && (s.header.startsWith(h) || (s.header.length >= 5 && h.startsWith(s.header)))) return i;
  }
  return null;
}

export function knownSender(s: SenderInfo): KnownSender | null {
  if (!s.header) return null;
  return knownByHeader.get(s.header) ?? null;
}

const BODY_RES: Array<[Issuer, RegExp]> = ISSUERS.map((i) => [i, new RegExp(i.body.source, 'gi')]);
/** Cheap pre-filter so most messages skip the per-issuer scan. */
const ANY_ISSUER_RE = new RegExp(ISSUERS.map((i) => `(?:${i.body.source})`).join('|'), 'i');
/** Mask payee/merchant VPA handles with equal-length spaces so a recipient handle never identifies the user's own bank. */
const VPA_MASK_RE = /\b[a-z0-9][a-z0-9._-]{0,64}@[a-z][a-z0-9.]{1,32}\b/gi;

/** Issuers named in the text, with positions. VPA handles are masked out; longer, more specific issuers win. */
export function issuersInText(text: string): Array<{ issuer: Issuer; index: number; end: number }> {
  const clean = text.includes('@') ? text.replace(VPA_MASK_RE, (m) => ' '.repeat(m.length)) : text;
  if (!ANY_ISSUER_RE.test(clean)) return [];
  const hits: Array<{ issuer: Issuer; index: number; end: number }> = [];
  for (const [issuer, re] of BODY_RES) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(clean))) {
      hits.push({ issuer, index: m.index, end: m.index + m[0].length });
      if (m[0].length === 0) re.lastIndex++;
    }
  }
  hits.sort((a, b2) => a.index - b2.index || b2.end - b2.index - (a.end - a.index));
  const out: typeof hits = [];
  for (const h of hits) {
    const prev = out[out.length - 1];
    if (prev && h.index < prev.end) continue;
    out.push(h);
  }
  return out;
}

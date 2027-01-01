/** Fictional people, merchants and places for the generator. No real personal data. */

export interface Merchant {
  name: string;
  vpa: string;
  cat: string;
  lo: number;
  hi: number;
}

const m = (name: string, vpa: string, cat: string, lo: number, hi: number): Merchant => ({ name, vpa, cat, lo, hi });

export const MERCHANTS: Merchant[] = [
  m('SWIGGY', 'swiggy.upi@axisbank', 'food', 120, 1400),
  m('ZOMATO', 'zomato.order@hdfcbank', 'food', 150, 1600),
  m('DOMINOS PIZZA', 'dominos@icici', 'food', 250, 1200),
  m('MCDONALDS', 'mcdonalds.hrpl@kotak', 'food', 180, 700),
  m('STARBUCKS', 'starbucks.tata@hdfcbank', 'food', 250, 900),
  m('CHAAYOS', 'chaayos@ybl', 'food', 90, 450),
  m('MEGHANA FOODS', 'meghanafoods@ybl', 'food', 300, 1800),
  m('ANNAPURNA TIFFIN CENTRE', 'annapurnatiffin@okaxis', 'food', 60, 300),
  m('HALDIRAMS', 'haldirams.pay@icici', 'food', 150, 900),
  m('BARBEQUE NATION', 'bbqnation@axisbank', 'food', 1200, 4500),
  m('BIGBASKET', 'bigbasket@icici', 'groceries', 400, 4500),
  m('BLINKIT', 'blinkit.payu@hdfcbank', 'groceries', 150, 2200),
  m('ZEPTO', 'zeptonow@ybl', 'groceries', 150, 1800),
  m('DMART AVENUE SUPERMARTS', 'dmart@sbi', 'groceries', 600, 6000),
  m('RELIANCE FRESH', 'reliancefresh@jio', 'groceries', 200, 2500),
  m('SRI SAI KIRANA STORE', 'srisaikirana@okhdfcbank', 'groceries', 80, 1500),
  m('SWIGGY INSTAMART', 'instamart@axisbank', 'groceries', 200, 2000),
  m('JIOMART', 'jiomart@jio', 'groceries', 300, 3000),
  m('AMAZON', 'amazon@apl', 'shopping', 199, 12000),
  m('FLIPKART', 'flipkart.payu@axisbank', 'shopping', 249, 18000),
  m('MYNTRA', 'myntra@icici', 'shopping', 399, 5000),
  m('AJIO', 'ajio.reliance@hdfcbank', 'shopping', 499, 4000),
  m('NYKAA', 'nykaa@icici', 'shopping', 299, 3500),
  m('CROMA', 'croma.infiniti@hdfcbank', 'shopping', 999, 45000),
  m('DECATHLON', 'decathlon@icici', 'shopping', 499, 6000),
  m('LENSKART', 'lenskart@ybl', 'shopping', 1000, 6000),
  m('WESTSIDE', 'westside.trent@hdfcbank', 'shopping', 700, 4000),
  m('UBER INDIA', 'uber.rides@hdfcbank', 'travel', 90, 900),
  m('OLA', 'olacabs@ybl', 'travel', 90, 850),
  m('RAPIDO', 'rapido.bike@axisbank', 'travel', 35, 250),
  m('NAMMA YATRI', 'nammayatri@ybl', 'travel', 60, 300),
  m('IRCTC', 'irctc.ticket@sbi', 'travel', 300, 4500),
  m('MAKEMYTRIP', 'makemytrip@icici', 'travel', 2500, 22000),
  m('INDIGO', 'interglobe@hdfcbank', 'travel', 3000, 14000),
  m('DMRC METRO', 'dmrc.metro@sbi', 'travel', 100, 500),
  m('REDBUS', 'redbus@icici', 'travel', 600, 2500),
  m('HPCL PETROL PUMP', 'hpcl.fuel@sbi', 'fuel', 500, 4000),
  m('INDIAN OIL', 'iocl.retail@icici', 'fuel', 500, 4000),
  m('BHARAT PETROLEUM', 'bpcl.smartfleet@hdfcbank', 'fuel', 500, 4000),
  m('SHELL INDIA', 'shellindia@axisbank', 'fuel', 700, 4500),
  m('KRISHNA FUEL POINT', 'krishnafuels@ybl', 'fuel', 300, 3000),
  m('NETFLIX', 'netflix@hdfcbank', 'entertainment', 149, 649),
  m('BOOKMYSHOW', 'bookmyshow@icici', 'entertainment', 250, 1800),
  m('PVR INOX', 'pvrinox@axisbank', 'entertainment', 300, 1600),
  m('SPOTIFY', 'spotify.in@icici', 'entertainment', 119, 199),
  m('JIOHOTSTAR', 'jiohotstar@jio', 'entertainment', 149, 1499),
  m('SONYLIV', 'sonyliv@icici', 'entertainment', 299, 999),
  m('BESCOM', 'bescom.bill@sbi', 'bills', 400, 3500),
  m('TATA POWER', 'tatapower@hdfcbank', 'bills', 500, 4000),
  m('ADANI ELECTRICITY', 'adanielectricity@icici', 'bills', 600, 4500),
  m('MAHANAGAR GAS', 'mgl.gas@axisbank', 'bills', 300, 1200),
  m('ACT FIBERNET', 'actfibernet@icici', 'bills', 700, 1500),
  m('TATA PLAY', 'tataplay@hdfcbank', 'bills', 250, 700),
  m('INDANE GAS', 'indane.lpg@sbi', 'bills', 850, 1100),
  m('JIO PREPAID RECHARGE', 'jio.recharge@jio', 'recharge', 149, 999),
  m('AIRTEL PREPAID', 'airtelprepaid@airtel', 'recharge', 179, 999),
  m('VI PREPAID', 'viprepaid@ybl', 'recharge', 179, 799),
  m('APOLLO PHARMACY', 'apollopharmacy@icici', 'health', 120, 2500),
  m('MEDPLUS', 'medplus@ybl', 'health', 100, 1800),
  m('TATA 1MG', 'tata1mg@hdfcbank', 'health', 200, 2500),
  m('PRACTO', 'practo@icici', 'health', 300, 1200),
  m('MANIPAL HOSPITAL', 'manipalhospitals@axisbank', 'health', 800, 25000),
  m('GUPTA MEDICAL HALL', 'guptamedical@okicici', 'health', 60, 900),
  m('CULTFIT', 'cultfit@icici', 'health', 999, 6000),
  m('BYJUS', 'byjus@hdfcbank', 'education', 2000, 25000),
  m('UDEMY', 'udemy@icici', 'education', 399, 3500),
  m('COURSERA', 'coursera@hdfcbank', 'education', 2000, 5000),
  m('DELHI PUBLIC SCHOOL', 'dpsfees@sbi', 'education', 8000, 45000),
  m('FIITJEE', 'fiitjee.fees@axisbank', 'education', 15000, 60000),
  m('NOBROKER RENT', 'nobroker.rent@icici', 'rent', 9000, 35000),
  m('NESTAWAY', 'nestaway@ybl', 'rent', 8000, 22000),
  m('ZERODHA BROKING', 'zerodha.broking@hdfcbank', 'investment', 1000, 50000),
  m('GROWW', 'groww.brk@validicici', 'investment', 500, 25000),
  m('ICCL', 'iccl.mf@hdfcbank', 'investment', 500, 20000),
  m('KUVERA', 'kuvera@icici', 'investment', 1000, 20000),
  m('UPSTOX', 'upstox@hdfcbank', 'investment', 1000, 30000),
  m('LIC OF INDIA', 'lic.premium@sbi', 'insurance', 1500, 40000),
  m('HDFC LIFE INSURANCE', 'hdfclife@hdfcbank', 'insurance', 2000, 50000),
  m('STAR HEALTH', 'starhealth@icici', 'insurance', 5000, 30000),
  m('ICICI LOMBARD', 'icicilombard@icici', 'insurance', 3000, 25000),
  m('ACKO GENERAL INSURANCE', 'acko@ybl', 'insurance', 1500, 12000),
];

export const byCat = (cat: string) => MERCHANTS.filter((x) => x.cat === cat);

export const FIRST = ['Aarav', 'Vivaan', 'Aditya', 'Arjun', 'Rohan', 'Kabir', 'Ishaan', 'Karthik', 'Siddharth', 'Rahul', 'Ananya', 'Diya', 'Priya', 'Sneha', 'Kavya', 'Meera', 'Pooja', 'Nisha', 'Lakshmi', 'Fatima', 'Imran', 'Joseph', 'Gurpreet', 'Harish', 'Suresh', 'Ramesh', 'Venkat', 'Deepa', 'Anjali', 'Tanvi'];
export const LAST = ['Sharma', 'Verma', 'Iyer', 'Nair', 'Reddy', 'Rao', 'Gupta', 'Patel', 'Shah', 'Mehta', 'Das', 'Banerjee', 'Kulkarni', 'Joshi', 'Menon', 'Pillai', 'Khan', 'Singh', 'Chopra', 'Bhat', 'Naidu', 'Mishra', 'Agarwal', 'Thomas', 'Fernandes'];
export const HANDLES = ['okaxis', 'oksbi', 'okhdfcbank', 'okicici', 'ybl', 'ibl', 'axl', 'paytm'];
export const EMPLOYERS = ['ACME SOFTWARE PVT LTD', 'NIMBUS TECHNOLOGIES LLP', 'BLUEPEAK ANALYTICS PVT LTD', 'ORBIT RETAIL LTD'];
export const LENDERS = ['BAJAJ FINANCE LTD', 'HDB FINANCIAL SERVICES', 'TATA CAPITAL LTD', 'HOME CREDIT INDIA'];
export const CITIES = ['Bengaluru', 'Chennai', 'Hyderabad', 'Pune', 'Mumbai', 'Delhi', 'Kochi', 'Mysuru', 'Goa', 'Jaipur'];
export const AIRPORTS = ['BLR', 'DEL', 'BOM', 'MAA', 'HYD', 'CCU', 'COK', 'PNQ', 'GOI', 'JAI'];
export const STATIONS = ['SBC', 'MAS', 'NDLS', 'MMCT', 'HYB', 'PUNE', 'ERS', 'MYS', 'JP', 'CSMT'];
export const DOCTORS = ['Meera Krishnan', 'Arvind Rao', 'Sunita Kapoor', 'Farhan Ali', 'Lata Subramanian', 'Vikram Desai'];
export const SHORT_URLS = ['bit.ly/3xKq9Za', 'tinyurl.com/kycupd8', 'cutt.ly/rwd771', 'rb.gy/ln4p2q', 'is.gd/claimnow'];
export const SHADY_URLS = ['http://sbi-yono-kyc.xyz/update', 'http://hdfc-netbank-verify.top/login', 'http://reward-points-redeem.club', 'http://parcel-customs-fee.site/pay', 'http://icici-kyc.online/pan'];

export function person(rnd: () => number): { name: string; vpa: string } {
  const f = FIRST[Math.floor(rnd() * FIRST.length)];
  const l = LAST[Math.floor(rnd() * LAST.length)];
  const h = HANDLES[Math.floor(rnd() * HANDLES.length)];
  const style = rnd();
  const vpa = style < 0.4 ? `${f.toLowerCase()}.${l.toLowerCase()}@${h}` : style < 0.7 ? `${f.toLowerCase()}${Math.floor(rnd() * 90 + 10)}@${h}` : `${Math.floor(rnd() * 4 + 6)}${String(Math.floor(rnd() * 1e9)).padStart(9, '0')}@${h}`;
  return { name: `${f} ${l}`, vpa };
}

export const CHAT_A = [
  'Hi, reached office?', 'Call me when you are free', 'Will be late today, start dinner without me', 'Did you pay the milk bill?',
  'Bhai kal cricket khelne chalega?', 'Happy birthday {n}! Have a great year', 'Ok done', 'Send me the photos from yesterday',
  'Mummy ne bola sabzi le aana', 'Where are you? Waiting at the gate', 'Meeting shifted to 4pm', 'Thanks for the help yesterday',
  'Can you pick up the kids at 3:30?', 'Reached home safely', 'Plz recharge my phone, balance khatam', 'Sending {n} number, note it',
  'Happy Diwali to you and family!', 'Dinner at 8 tonight?', 'Let me know once you land', 'Sorry missed your call, driving',
];
export const CHAT_B = [
  'Kab aa rahe ho?', 'Train is running 40 mins late', 'Gas cylinder booked, delivery tomorrow', 'Don\'t forget the PTA meeting on Saturday',
  'Good morning ji', 'Haan theek hai, kal baat karte hain', 'Pls share the wifi password', 'Movie tickets booked for Sunday evening',
  'Can you transfer 500 for the gift? Will return', 'Maid will not come today', 'Plumber number bhejo', 'Congrats on the new job {n}!',
  'Aaj office se jaldi nikalna', 'Landed. Taking a cab now', 'Shall we meet at the mall at 6?', 'Please call back, urgent',
];

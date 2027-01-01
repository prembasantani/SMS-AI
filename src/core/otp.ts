/** One-time-password detection and code extraction. */

const STRONG_KW_RE =
  /\b(?:otp|o\.t\.p|one[\s-]?time[\s-]?(?:pass(?:word|code)?|pin|code)|verification\s+code|verify\s+code|security\s+code|login\s+code|sign[\s-]?in\s+code|auth(?:entication|orization)?\s+code|confirmation\s+code|access\s+code|passcode|secret\s+code|2fa|mpin\s+reset\s+code)\b/gi;
const WEAK_KW_RE = /\bcode\b/gi;
const WEAK_CONTEXT_RE = /\b(?:verify|verification|login|log in|sign in|signin|authenticate|confirm your|do not share|don'?t share|never share|valid for|expires? in|is your|to complete|to proceed)\b/i;

// 4-8 digit codes; not amounts, not masked numbers, not parts of dates/phones. "G-123456" allowed.
const CODE_RE = /(?<![\d,./\-₹*A-Za-z]|rs\.?\s?|inr\s?|rs\s)(?:[A-Z]-)?(\d{4,8})(?![\d,]|\.\d|\/\d|-\d|:\d)/gi;

export function hasOtpKeyword(body: string): boolean {
  STRONG_KW_RE.lastIndex = 0;
  return STRONG_KW_RE.test(body);
}

/** Returns the code if the message is an OTP message, else null. */
export function extractOtp(body: string): string | null {
  const kws: Array<[number, number]> = [];
  STRONG_KW_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = STRONG_KW_RE.exec(body))) kws.push([m.index, m.index + m[0].length]);
  if (!kws.length && WEAK_CONTEXT_RE.test(body)) {
    WEAK_KW_RE.lastIndex = 0;
    while ((m = WEAK_KW_RE.exec(body))) kws.push([m.index, m.index + m[0].length]);
  }
  if (!kws.length) return null;

  let best: { code: string; score: number } | null = null;
  CODE_RE.lastIndex = 0;
  while ((m = CODE_RE.exec(body))) {
    const code = m[1];
    const start = m.index + m[0].length - code.length;
    const end = start + code.length;
    const before = body.slice(Math.max(0, start - 30), start);
    // account / card digits and reference numbers are not OTPs
    if (/(?:a\/c|acct?|account|card|ending|ending with|no\.?|ref(?:erence)?|txn|order|policy|pnr|awb|id|tracking)\s*[:#.\-]?\s*$/i.test(before) &&
        !/(?:otp|code|password|pin)\s*(?:no\.?|is|:)?\s*[:#.\-]?\s*$/i.test(before)) continue;
    if (/^\s*(?:rs|inr|₹)\b/i.test(body.slice(end, end + 5))) continue;
    if (/^(?:19|20)\d{2}$/.test(code) && /\b(?:in|of|year)\s*$/i.test(before)) continue;
    let dist = Infinity;
    for (const [a, b] of kws) dist = Math.min(dist, start >= b ? start - b : a - end);
    if (dist > 140) continue;
    if (/^(?:19|20)\d{2}$/.test(code) && /(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[\s,-]*$|[-/.]\d{1,2}[-/.]?$/i.test(before)) continue;
    let score = 100 - dist;
    if (/(?:\bis|:|-|=)\s*$/i.test(before)) score += 25;
    if (/^\s*(?:is|as)\b/i.test(body.slice(end, end + 6))) score += 25;
    if (!best || score > best.score) best = { code, score };
  }
  return best?.code ?? null;
}

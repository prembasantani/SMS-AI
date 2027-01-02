package com.prem.pawket.sms

/**
 * Conservative one-time-code finder. Returns null unless the text has an OTP keyword AND a
 * standalone 4-8 digit code close to it that is not an amount, account tail, date or time.
 * False negatives are fine (the normal message notification is shown); false positives are not.
 */
object Otp {
  private val KEYWORD = Regex(
    "(?i)\\b(?:otp|one[\\s-]?time[\\s-]?(?:password|passcode|pin|code)|" +
      "(?:verification|security|login|sign[\\s-]?in|auth(?:entication)?|confirmation|access|2fa|secret)\\s+(?:code|pin)|" +
      "passcode|code\\s+is)\\b"
  )

  // 4-8 digits, not glued to letters/digits, not part of a decimal, date (12-05-2024), time or masked number.
  private val CANDIDATE = Regex(
    "(?<![0-9A-Za-z₹*.,/])(?<!\\d[-/.:])(\\d{4,8})(?![0-9A-Za-z])(?![.,/:-]\\d)"
  )

  private val MONEY_OR_ACCOUNT_BEFORE = Regex(
    "(?i)(?:rs\\.?|inr|₹|amt\\.?|amount|usd|\\$|a/c(?:\\s*no\\.?)?|acct|account(?:\\s*no\\.?)?|card|ending(?:\\s+(?:with|in))?|xx+|mobile|ph(?:one)?\\.?)\\s*:?\\s*$"
  )
  private val MONEY_AFTER = Regex("(?i)^\\s*(?:rs\\b|inr\\b|₹|/-|rupees)")

  private val MONTH_BEFORE =
    Regex("(?i)\\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?,?\\s*$")

  private const val WINDOW = 80

  fun extract(body: String?): String? {
    if (body.isNullOrBlank() || body.length > 600) return null
    val keywords = KEYWORD.findAll(body).map { it.range }.toList()
    if (keywords.isEmpty()) return null

    var best: String? = null
    var bestDistance = Int.MAX_VALUE
    for (m in CANDIDATE.findAll(body)) {
      val range = m.groups[1]!!.range
      val before = body.substring(maxOf(0, range.first - 16), range.first)
      if (MONEY_OR_ACCOUNT_BEFORE.containsMatchIn(before)) continue
      val after = body.substring(range.last + 1, minOf(body.length, range.last + 10))
      if (MONEY_AFTER.containsMatchIn(after)) continue
      val value = m.groupValues[1]
      // "valid till 05 Jan 2025": a year after a month name is not a code.
      if (value.length == 4 && value.toInt() in 1990..2099 && MONTH_BEFORE.containsMatchIn(before)) continue
      for (k in keywords) {
        val d = when {
          range.first > k.last -> range.first - k.last - 1
          range.last < k.first -> k.first - range.last - 1
          else -> 0
        }
        if (d <= WINDOW && d < bestDistance) {
          bestDistance = d
          best = value
        }
      }
    }
    return best
  }
}

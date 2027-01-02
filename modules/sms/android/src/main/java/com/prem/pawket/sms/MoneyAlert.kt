package com.prem.pawket.sms

/** Turns a bank or card SMS into a short notification headline. Null when it is not a completed movement. */
object MoneyAlert {
  data class Headline(val title: String, val detail: String)

  private val AMOUNT = Regex("(?:rs\\.?|inr|₹)\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)", RegexOption.IGNORE_CASE)
  private val DEBIT = Regex("\\b(debited|spent|withdrawn|deducted|paid|sent|purchase)\\b", RegexOption.IGNORE_CASE)
  private val CREDIT = Regex("\\b(credited|received|deposited|refunded|reversed)\\b", RegexOption.IGNORE_CASE)
  private val NOT_DONE = Regex("\\b(otp|will be|due|failed|declined|request(?:ed)?|offer|apply|eligible)\\b", RegexOption.IGNORE_CASE)
  private val PAID_FROM_OWN = Regex("\\bfrom\\s+your\\s+(?:[a-z]+\\s+){0,2}(?:a/c|acct|account)\\b", RegexOption.IGNORE_CASE)
  private val DIGITS = Regex("(?:a/c|acct|account|card)\\D{0,14}?(?:x+|\\*+)?([0-9]{3,6})\\b", RegexOption.IGNORE_CASE)
  private val MERCHANT = Regex("\\b(?:at|to|towards)\\s+([A-Za-z][A-Za-z0-9 &'._-]{1,28}?)(?=\\s+(?:on|ref|upi|via|avl|from)\\b|[.,;(]|$)", RegexOption.IGNORE_CASE)

  fun headline(address: String, body: String): Headline? {
    // people never produce money alerts; only alphanumeric sender headers do
    if (address.none { it.isLetter() } || NOT_DONE.containsMatchIn(body)) return null
    val amount = AMOUNT.find(body)?.groupValues?.get(1) ?: return null
    val d = DEBIT.find(body)?.range?.first
    val c = CREDIT.find(body)?.range?.first
    if (d == null && c == null) return null
    val debit = (d != null && (c == null || d < c)) || PAID_FROM_OWN.containsMatchIn(body)
    val last = DIGITS.find(body)?.groupValues?.get(1)
    val source = if (body.contains("card", ignoreCase = true)) "card" else "a/c"
    val merchant = MERCHANT.find(body)?.groupValues?.get(1)?.trim()?.takeUnless { it.startsWith("your", ignoreCase = true) }
    val detail = listOfNotNull(
      last?.let { "$source ••$it" },
      merchant?.let { (if (debit) "to " else "via ") + it },
    ).joinToString(" · ")
    return Headline(if (debit) "Debited ₹$amount" else "Credited ₹$amount", detail)
  }
}

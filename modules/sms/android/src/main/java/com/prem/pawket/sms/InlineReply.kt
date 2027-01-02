package com.prem.pawket.sms

/**
 * Pure helpers for Android notification RemoteInput inline reply (zero Android framework deps so
 * JUnit tests cover them directly).
 */
object InlineReply {
  private val PHONE_RE = Regex("^\\+?\\d{7,15}$")

  /** Only reply-capable phone numbers get inline Reply; alphanumeric DLT headers and short codes do not. */
  fun canReplyTo(address: String?): Boolean {
    if (address.isNullOrBlank()) return false
    val compact = address.trim().replace(Regex("[\\s()\\-.]"), "")
    if (compact.any { it.isLetter() }) return false
    return PHONE_RE.matches(compact)
  }

  /** Trims inline reply text; returns null for empty or whitespace-only input. */
  fun normalizeReplyText(raw: CharSequence?): String? {
    val s = raw?.toString()?.trim()
    return if (s.isNullOrEmpty()) null else s
  }

  /**
   * Picks the SIM subscription ID for inline reply:
   * 1. Conversation's last used SIM (if valid >= 0)
   * 2. Incoming notification message's SIM (if valid >= 0)
   * 3. System default SMS subscription ID (if valid >= 0)
   * 4. -1 (let Android use default)
   * Never silently switches away from a known conversation SIM.
   */
  fun chooseSubId(threadLastSubId: Int, incomingSubId: Int, defaultSmsSubId: Int): Int = when {
    threadLastSubId >= 0 -> threadLastSubId
    incomingSubId >= 0 -> incomingSubId
    defaultSmsSubId >= 0 -> defaultSmsSubId
    else -> -1
  }

  /** Tracks recent broadcast keys to avoid duplicate sends from repeated RemoteInput broadcasts. */
  fun claimKey(seen: MutableSet<String>, key: String, maxSize: Int = 64): Boolean {
    if (!seen.add(key)) return false
    while (seen.size > maxSize) {
      val it = seen.iterator()
      if (it.hasNext()) {
        it.next()
        it.remove()
      } else break
    }
    return true
  }
}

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
   * Picks the SIM subscription ID for inline reply (and default composer selection):
   * 1. Phone's default SMS SIM (if valid >= 0 and active when activeSubIds is provided)
   * 2. Mobile data SIM (when SMS default is unset / "Ask every time")
   * 3. First active SIM (if any)
   * 4. -1 (let Android pick)
   * Last-used or incoming SIM must never override the phone's default SMS SIM.
   */
  fun chooseSubId(
    defaultSmsSubId: Int,
    defaultDataSubId: Int,
    activeSubIds: List<Int> = emptyList(),
  ): Int {
    val active = activeSubIds.filter { it >= 0 }
    if (defaultSmsSubId >= 0 && (active.isEmpty() || active.contains(defaultSmsSubId))) return defaultSmsSubId
    if (defaultDataSubId >= 0 && (active.isEmpty() || active.contains(defaultDataSubId))) return defaultDataSubId
    return active.firstOrNull() ?: -1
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

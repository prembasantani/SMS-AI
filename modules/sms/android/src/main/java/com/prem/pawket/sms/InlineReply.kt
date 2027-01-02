package com.prem.pawket.sms

/**
 * Pure helpers for Android notification RemoteInput inline reply and MessagingStyle conversation
 * history (zero Android framework deps so JUnit tests cover every edge case directly).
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

  // ---------- Persistent per-thread notification conversation history ----------

  const val STATUS_SENDING = "Sending…"
  const val STATUS_SENT = "Sent"
  const val STATUS_FAILED = "Not sent"

  data class NotifMsg(
    val id: String,
    val msgId: Long,
    val text: String,
    val at: Long,
    val fromMe: Boolean,
    val status: String? = null,
    val simLabel: String? = null,
  )

  /** Appends a message (deduped by [NotifMsg.id]) and keeps only the newest [max] entries. */
  fun appendAndCap(list: List<NotifMsg>, msg: NotifMsg, max: Int = 10): List<NotifMsg> {
    val filtered = list.filter { it.id != msg.id }
    val out = filtered + msg
    return if (out.size > max) out.subList(out.size - max, out.size) else out
  }

  /** Updates the status (and optional resolved system msgId) of one outgoing notification reply. */
  fun updateStatus(
    list: List<NotifMsg>,
    matchId: String? = null,
    matchMsgId: Long = -1L,
    newMsgId: Long = -1L,
    newStatus: String,
    simLabel: String? = null,
  ): List<NotifMsg> = list.map { m ->
    val hit = (matchId != null && m.id == matchId) || (matchMsgId > 0L && m.msgId == matchMsgId)
    if (!hit) m
    else m.copy(
      msgId = if (newMsgId > 0L) newMsgId else m.msgId,
      status = newStatus,
      simLabel = simLabel ?: m.simLabel,
    )
  }

  /** Formats an outgoing notification reply with SIM name and Sending/Sent/Not sent state. */
  fun formatOutgoingText(text: String, status: String?, simLabel: String?): String {
    val sim = simLabel?.takeIf { it.isNotBlank() }
    return when {
      status == null || status == STATUS_SENT -> if (sim != null) "$text\nSent · $sim" else text
      status == STATUS_SENDING -> if (sim != null) "$text\nSending… · $sim" else "$text\nSending…"
      status.startsWith(STATUS_FAILED) -> if (sim != null) "$text\n$status · $sim" else "$text\n$status"
      else -> if (sim != null) "$text\n$status · $sim" else "$text\n$status"
    }
  }

  private fun escField(s: String): String =
    s.replace("\\", "\\\\").replace("\t", "\\t").replace("\n", "\\n")

  private fun unescField(s: String): String {
    val sb = StringBuilder(s.length)
    var i = 0
    while (i < s.length) {
      val ch = s[i]
      if (ch == '\\' && i + 1 < s.length) {
        when (s[i + 1]) {
          'n' -> sb.append('\n')
          't' -> sb.append('\t')
          '\\' -> sb.append('\\')
          else -> sb.append(s[i + 1])
        }
        i += 2
      } else {
        sb.append(ch)
        i++
      }
    }
    return sb.toString()
  }

  /** Compact line-based encoding safe for SharedPreferences (no external JSON dependency). */
  fun encodeThread(list: List<NotifMsg>): String =
    list.joinToString("\n") { m ->
      listOf(
        escField(m.id),
        m.msgId.toString(),
        m.at.toString(),
        if (m.fromMe) "1" else "0",
        escField(m.status.orEmpty()),
        escField(m.simLabel.orEmpty()),
        escField(m.text),
      ).joinToString("\t")
    }

  fun decodeThread(raw: String?): List<NotifMsg> {
    if (raw.isNullOrBlank()) return emptyList()
    val out = ArrayList<NotifMsg>()
    for (line in raw.split("\n")) {
      if (line.isBlank()) continue
      val parts = line.split("\t", limit = 7)
      if (parts.size < 7) continue
      val msgId = parts[1].toLongOrNull() ?: -1L
      val at = parts[2].toLongOrNull() ?: continue
      out += NotifMsg(
        id = unescField(parts[0]),
        msgId = msgId,
        at = at,
        fromMe = parts[3] == "1",
        status = unescField(parts[4]).takeIf { it.isNotEmpty() },
        simLabel = unescField(parts[5]).takeIf { it.isNotEmpty() },
        text = unescField(parts[6]),
      )
    }
    return out
  }
}

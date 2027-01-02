package com.prem.pawket.sms

/**
 * Pure delivery-report & retry-guard helpers (no Android framework dependencies, so JUnit tests
 * exercise them directly).
 *
 * Multipart delivery persistence uses SharedPreferences ("pawket_delivery_parts") keyed by the
 * system SMS provider `_id` (`msg_<id>`) alongside an `attempt` token. Storing per-part statuses
 * separately from `Telephony.Sms.STATUS` lets us aggregate out-of-order multipart callbacks and
 * only write STATUS_COMPLETE once every part confirms delivery, while ignoring stale callbacks
 * from earlier retry attempts.
 */
object DeliveryStatus {
  const val STATUS_NONE = -1
  const val STATUS_COMPLETE = 0
  const val STATUS_PENDING = 32
  const val STATUS_FAILED = 64

  const val NAME_NONE = "none"
  const val NAME_PENDING = "pending"
  const val NAME_DELIVERED = "delivered"
  const val NAME_FAILED = "failed"

  fun statusName(status: Int): String = when {
    status == STATUS_COMPLETE -> NAME_DELIVERED
    status in 1 until STATUS_FAILED -> NAME_PENDING
    status >= STATUS_FAILED -> NAME_FAILED
    else -> NAME_NONE
  }

  /**
   * Maps a 3GPP TS 23.040 §9.2.3.15 TP-Status byte (from `SmsMessage.getStatus()`) to Android's
   * `Telephony.Sms.STATUS` values. Unknown/missing values return STATUS_NONE so we never invent
   * a false Delivered or Failed state.
   */
  fun fromTpStatus(tpStatus: Int?): Int {
    if (tpStatus == null || tpStatus < 0) return STATUS_NONE
    val code = tpStatus and 0x7F
    return when {
      code == 0 -> STATUS_COMPLETE
      code in 1..0x3F -> STATUS_PENDING
      else -> STATUS_FAILED
    }
  }

  /**
   * Aggregates per-part `Telephony.Sms.STATUS` values for a message with [totalParts] parts.
   * - Any part >= STATUS_FAILED -> STATUS_FAILED
   * - All parts [0, totalParts) confirmed STATUS_COMPLETE -> STATUS_COMPLETE
   * - Any part known (PENDING or partial COMPLETE) -> STATUS_PENDING
   * - Otherwise -> STATUS_NONE
   */
  fun aggregate(totalParts: Int, parts: Map<Int, Int>): Int {
    val total = totalParts.coerceAtLeast(1)
    if (parts.isEmpty()) return STATUS_NONE
    if (parts.values.any { it >= STATUS_FAILED }) return STATUS_FAILED
    var allDelivered = true
    for (i in 0 until total) {
      if (parts[i] != STATUS_COMPLETE) {
        allDelivered = false
        break
      }
    }
    return if (allDelivered) STATUS_COMPLETE else STATUS_PENDING
  }

  /** Serializes `(attempt, totalParts, parts)` into a compact SharedPreferences string. */
  fun encode(attempt: Long, totalParts: Int, parts: Map<Int, Int>): String {
    val pairs = parts.entries.sortedBy { it.key }.joinToString(",") { "${it.key}:${it.value}" }
    return "$attempt|$totalParts|$pairs"
  }

  data class Decoded(val attempt: Long, val totalParts: Int, val parts: MutableMap<Int, Int>)

  fun decode(raw: String?): Decoded? {
    if (raw.isNullOrBlank()) return null
    val segs = raw.split("|", limit = 3)
    if (segs.size < 3) return null
    val attempt = segs[0].toLongOrNull() ?: return null
    val total = segs[1].toIntOrNull()?.coerceAtLeast(1) ?: return null
    val map = LinkedHashMap<Int, Int>()
    if (segs[2].isNotEmpty()) {
      for (item in segs[2].split(",")) {
        val kv = item.split(":", limit = 2)
        if (kv.size != 2) continue
        val idx = kv[0].toIntOrNull() ?: continue
        val st = kv[1].toIntOrNull() ?: continue
        if (idx in 0 until total) map[idx] = st
      }
    }
    return Decoded(attempt, total, map)
  }

  /** Pure guard for safe retry: only FAILED rows with valid positive IDs not already retrying. */
  fun canRetry(type: Int, failedType: Int, messageId: Long, inFlight: Set<Long>): Boolean =
    messageId > 0L && type == failedType && !inFlight.contains(messageId)

  /** True if an incoming sent/delivered broadcast belongs to the current retry attempt. */
  fun isCurrentAttempt(expectedAttempt: Long, incomingAttempt: Long): Boolean =
    expectedAttempt <= 0L || incomingAttempt <= 0L || expectedAttempt == incomingAttempt
}

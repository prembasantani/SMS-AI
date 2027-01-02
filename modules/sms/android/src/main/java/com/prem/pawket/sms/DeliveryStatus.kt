package com.prem.pawket.sms

/**
 * Pure delivery-report, diagnostics & retry-guard helpers (no Android framework dependencies, so
 * JUnit tests exercise them directly).
 *
 * Multipart delivery persistence uses SharedPreferences ("pawket_delivery_parts") keyed by the
 * system SMS provider `_id` (`msg_<id>`) alongside an `attempt` token. Raw send/delivery callback
 * diagnostics persist separately in "pawket_delivery_diag" keyed by `msg_<id>` so message details
 * can display the exact message id, SIM, attempt, result code, report format, raw TP-Status and
 * verification result across app restarts and reboots.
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

  // Android SmsManager.RESULT_ERROR_* constants (kept as ints so this object stays framework-free).
  private const val RESULT_OK = -1 // Activity.RESULT_OK
  private const val RESULT_ERROR_GENERIC_FAILURE = 1
  private const val RESULT_ERROR_RADIO_OFF = 2
  private const val RESULT_ERROR_NULL_PDU = 3
  private const val RESULT_ERROR_NO_SERVICE = 4
  private const val RESULT_ERROR_LIMIT_EXCEEDED = 5
  private const val RESULT_ERROR_FDN_CHECK_FAILURE = 6
  private const val RESULT_ERROR_SHORT_CODE_NOT_ALLOWED = 7
  private const val RESULT_ERROR_SHORT_CODE_NEVER_ALLOWED = 8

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
   * Returns true ONLY when the carrier callback carries a real, non-empty SMS status report in a
   * recognized format (3gpp / 3gpp2) confirming delivery (`STATUS_COMPLETE`).
   * Protects against bogus/malformed PDUs whose `getStatus()` defaults to 0.
   */
  fun isVerifiedDelivery(
    pduPresent: Boolean,
    isStatusReport: Boolean,
    format: String?,
    tpStatus: Int?,
  ): Boolean {
    if (!pduPresent || !isStatusReport) return false
    if (!format.isNullOrEmpty() && format != "3gpp" && format != "3gpp2") return false
    return fromTpStatus(tpStatus) == STATUS_COMPLETE
  }

  /** Maps a delivery callback into a Telephony.Sms.STATUS value without inventing Delivered. */
  fun deliveryStatusFromReport(
    pduPresent: Boolean,
    isStatusReport: Boolean,
    format: String?,
    tpStatus: Int?,
  ): Int {
    if (!pduPresent || !isStatusReport) return STATUS_NONE
    if (!format.isNullOrEmpty() && format != "3gpp" && format != "3gpp2") return STATUS_NONE
    return fromTpStatus(tpStatus)
  }

  /** Human-readable reason for an `SmsSentReceiver` resultCode / errorCode. */
  fun sentErrorReason(resultCode: Int, errorCode: Int): String = when (resultCode) {
    RESULT_OK -> "OK"
    RESULT_ERROR_NO_SERVICE -> "No mobile network"
    RESULT_ERROR_RADIO_OFF -> "Airplane mode or radio off"
    RESULT_ERROR_LIMIT_EXCEEDED -> "SMS limit reached"
    RESULT_ERROR_FDN_CHECK_FAILURE -> "Blocked by fixed dialing"
    RESULT_ERROR_SHORT_CODE_NOT_ALLOWED -> "Short code not allowed"
    RESULT_ERROR_SHORT_CODE_NEVER_ALLOWED -> "Short code blocked"
    RESULT_ERROR_NULL_PDU -> "Carrier message error (null PDU)"
    RESULT_ERROR_GENERIC_FAILURE -> if (errorCode != 0 && errorCode != resultCode) {
      "Carrier rejected send (error $errorCode)"
    } else {
      "Carrier rejected send (check SIM balance or signal)"
    }
    else -> "Send failed (code $resultCode${if (errorCode != resultCode && errorCode != 0) ", error $errorCode" else ""})"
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

  /**
   * Pure guard for safe retry: FAILED, OUTBOX, or QUEUED rows with valid positive IDs not already
   * retrying. Callers must warn the user before retrying a pending (OUTBOX/QUEUED) row.
   */
  fun canRetry(
    type: Int,
    failedType: Int,
    outboxType: Int,
    queuedType: Int,
    messageId: Long,
    inFlight: Set<Long>,
  ): Boolean =
    messageId > 0L && (type == failedType || type == outboxType || type == queuedType) && !inFlight.contains(messageId)

  /**
   * Strict guard: an incoming sent/delivered broadcast belongs to the current attempt ONLY when
   * both attempt tokens are positive and equal.
   */
  fun isCurrentAttempt(expectedAttempt: Long, incomingAttempt: Long): Boolean =
    expectedAttempt > 0L && incomingAttempt > 0L && expectedAttempt == incomingAttempt

  /** Builds a compact, safe JSON string for callback diagnostics (no external JSON dependency). */
  fun formatDiagJson(fields: Map<String, Any?>): String {
    fun esc(s: String): String = buildString {
      append('"')
      for (ch in s) {
        when (ch) {
          '\\' -> append("\\\\")
          '"' -> append("\\\"")
          '\n' -> append("\\n")
          '\r' -> append("\\r")
          '\t' -> append("\\t")
          else -> if (ch.code < 0x20) append(' ') else append(ch)
        }
      }
      append('"')
    }
    return fields.entries
      .filter { it.value != null }
      .joinToString(",", "{", "}") { (k, v) ->
        val encoded = when (v) {
          is Number, is Boolean -> v.toString()
          else -> esc(v.toString())
        }
        "${esc(k)}:$encoded"
      }
  }
}

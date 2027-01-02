package com.prem.pawket.sms

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Telephony
import android.telephony.SmsManager
import android.telephony.SmsMessage
import android.telephony.SubscriptionManager
import android.util.Log
import java.util.Collections
import java.util.concurrent.atomic.AtomicLong
import org.json.JSONObject

object SmsSender {
  private const val TAG = "PawketSms"
  const val ACTION_SENT = "com.prem.pawket.sms.SENT"
  const val ACTION_DELIVERED = "com.prem.pawket.sms.DELIVERED"
  const val EXTRA_URI = "uri"
  const val EXTRA_PART = "part"
  const val EXTRA_PARTS = "parts"
  const val EXTRA_ADDRESS = "address"
  const val EXTRA_ATTEMPT = "attempt"
  const val EXTRA_SUB_ID = "subId"

  private const val PREFS_DELIVERY = "pawket_delivery_parts"
  private const val PREFS_SENT = "pawket_sent_parts"
  private const val PREFS_DIAG = "pawket_delivery_diag"
  private val inFlightRetries: MutableSet<Long> = Collections.synchronizedSet(HashSet())
  private val attemptSeq = AtomicLong(System.currentTimeMillis() * 1000L)

  private fun nextAttempt(): Long = attemptSeq.incrementAndGet()

  @Suppress("DEPRECATION")
  private fun manager(context: Context, subId: Int): SmsManager {
    val valid = subId >= 0 && subId != SubscriptionManager.INVALID_SUBSCRIPTION_ID
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val base = context.getSystemService(SmsManager::class.java)
      if (valid) base.createForSubscriptionId(subId) else base
    } else {
      if (valid) SmsManager.getSmsManagerForSubscriptionId(subId) else SmsManager.getDefault()
    }
  }

  private fun prefs(context: Context, name: String) =
    context.getSharedPreferences(name, Context.MODE_PRIVATE)

  internal fun initAttempt(context: Context, msgId: Long, attempt: Long, totalParts: Int, subId: Int) {
    val encoded = DeliveryStatus.encode(attempt, totalParts, emptyMap())
    prefs(context, PREFS_DELIVERY).edit().putString("msg_$msgId", encoded).apply()
    prefs(context, PREFS_SENT).edit().putString("msg_$msgId", encoded).apply()
    val diag = DeliveryStatus.formatDiagJson(
      mapOf(
        "messageId" to msgId,
        "subId" to subId,
        "attempt" to attempt,
        "totalParts" to totalParts,
        "startedAt" to System.currentTimeMillis(),
      ),
    )
    prefs(context, PREFS_DIAG).edit().putString("msg_$msgId", diag).apply()
  }

  internal fun clearAttempt(context: Context, msgId: Long) {
    prefs(context, PREFS_DELIVERY).edit().remove("msg_$msgId").apply()
    prefs(context, PREFS_SENT).edit().remove("msg_$msgId").apply()
  }

  internal fun updateDiag(context: Context, msgId: Long, patch: Map<String, Any?>) {
    if (msgId <= 0L) return
    synchronized(this) {
      val sp = prefs(context, PREFS_DIAG)
      val base = LinkedHashMap<String, Any?>()
      sp.getString("msg_$msgId", null)?.let { raw ->
        try {
          val obj = JSONObject(raw)
          val keys = obj.keys()
          while (keys.hasNext()) {
            val k = keys.next()
            base[k] = obj.opt(k)
          }
        } catch (_: Exception) { /* reset malformed JSON */ }
      }
      base["messageId"] = msgId
      for ((k, v) in patch) {
        if (v != null) base[k] = v
      }
      sp.edit().putString("msg_$msgId", DeliveryStatus.formatDiagJson(base)).apply()
    }
  }

  fun getDeliveryDiag(context: Context, msgId: Long): String? =
    if (msgId <= 0L) null else prefs(context, PREFS_DIAG).getString("msg_$msgId", null)

  fun getDeliveryTime(context: Context, msgId: Long): Long? {
    val raw = getDeliveryDiag(context, msgId) ?: return null
    return try {
      val obj = JSONObject(raw)
      if (obj.has("deliveredAt") && !obj.isNull("deliveredAt")) obj.optLong("deliveredAt").takeIf { it > 0L } else null
    } catch (_: Exception) {
      null
    }
  }

  internal fun currentAttempt(context: Context, name: String, msgId: Long): DeliveryStatus.Decoded? =
    DeliveryStatus.decode(prefs(context, name).getString("msg_$msgId", null))

  internal fun recordSentPart(context: Context, msgId: Long, attempt: Long, part: Int, totalParts: Int, status: Int): Int? {
    synchronized(this) {
      val cur = currentAttempt(context, PREFS_SENT, msgId) ?: return null
      if (!DeliveryStatus.isCurrentAttempt(cur.attempt, attempt)) return null
      cur.parts[part] = status
      val agg = DeliveryStatus.aggregate(cur.totalParts, cur.parts)
      if (agg == DeliveryStatus.STATUS_COMPLETE || agg == DeliveryStatus.STATUS_FAILED) {
        prefs(context, PREFS_SENT).edit().remove("msg_$msgId").apply()
      } else {
        prefs(context, PREFS_SENT).edit().putString("msg_$msgId", DeliveryStatus.encode(cur.attempt, cur.totalParts, cur.parts)).apply()
      }
      return agg
    }
  }

  internal fun recordDeliveryPart(context: Context, msgId: Long, attempt: Long, part: Int, totalParts: Int, status: Int): Int? {
    synchronized(this) {
      val cur = currentAttempt(context, PREFS_DELIVERY, msgId) ?: return null
      if (!DeliveryStatus.isCurrentAttempt(cur.attempt, attempt)) return null
      cur.parts[part] = status
      val agg = DeliveryStatus.aggregate(cur.totalParts, cur.parts)
      if (agg == DeliveryStatus.STATUS_COMPLETE || agg == DeliveryStatus.STATUS_FAILED) {
        prefs(context, PREFS_DELIVERY).edit().remove("msg_$msgId").apply()
      } else {
        prefs(context, PREFS_DELIVERY).edit().putString("msg_$msgId", DeliveryStatus.encode(cur.attempt, cur.totalParts, cur.parts)).apply()
      }
      return agg
    }
  }

  private fun dispatch(app: Context, to: String, body: String, subId: Int, uri: Uri?, attempt: Long) {
    val mgr = manager(app, subId)
    val parts = mgr.divideMessage(body)
    val msgId = uri?.let { try { ContentUris.parseId(it) } catch (_: Exception) { -1L } } ?: -1L
    val key = if (msgId > 0L) msgId.toString() else "n$attempt"
    if (msgId > 0L) initAttempt(app, msgId, attempt, parts.size, subId)

    val flags = PendingIntent.FLAG_UPDATE_CURRENT or
      (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
    val sent = ArrayList<PendingIntent>(parts.size)
    val delivered = ArrayList<PendingIntent>(parts.size)
    parts.indices.forEach { i ->
      val sentIntent = Intent(app, SmsSentReceiver::class.java).apply {
        action = ACTION_SENT
        data = Uri.parse("pawket://sent/$key/$attempt/$i")
        uri?.let { putExtra(EXTRA_URI, it.toString()) }
        putExtra(EXTRA_PART, i)
        putExtra(EXTRA_PARTS, parts.size)
        putExtra(EXTRA_ADDRESS, to)
        putExtra(EXTRA_ATTEMPT, attempt)
        putExtra(EXTRA_SUB_ID, subId)
      }
      sent += PendingIntent.getBroadcast(app, "s:$key:$attempt:$i".hashCode(), sentIntent, flags)

      val deliveredIntent = Intent(app, SmsDeliveredReceiver::class.java).apply {
        action = ACTION_DELIVERED
        data = Uri.parse("pawket://delivered/$key/$attempt/$i")
        uri?.let { putExtra(EXTRA_URI, it.toString()) }
        putExtra(EXTRA_PART, i)
        putExtra(EXTRA_PARTS, parts.size)
        putExtra(EXTRA_ATTEMPT, attempt)
        putExtra(EXTRA_SUB_ID, subId)
      }
      delivered += PendingIntent.getBroadcast(app, "d:$key:$attempt:$i".hashCode(), deliveredIntent, flags)
    }
    try {
      if (parts.size == 1) {
        mgr.sendTextMessage(to, null, parts[0], sent[0], delivered[0])
      } else {
        mgr.sendMultipartTextMessage(to, null, parts, sent, delivered)
      }
    } catch (e: Exception) {
      Log.e(TAG, "send failed", e)
      val reason = e.message?.takeIf { it.isNotBlank() } ?: e.javaClass.simpleName
      if (msgId > 0L) {
        clearAttempt(app, msgId)
        updateDiag(
          app,
          msgId,
          mapOf(
            "subId" to subId,
            "attempt" to attempt,
            "sentResultCode" to -999,
            "sentReason" to reason,
            "sentAt" to System.currentTimeMillis(),
          ),
        )
      }
      uri?.let {
        SmsStore.setType(app, it, SmsStore.TYPE_FAILED)
        SmsStore.setStatus(app, it, DeliveryStatus.STATUS_FAILED)
      }
      Notifier.ensureChannels(app)
      val threadId = uri?.let { SmsStore.byUri(app, it)?.threadId }
      Notifier.showSendFailed(app, to, threadId, reason)
      Bridge.emit(Bridge.EVENT_CHANGED)
      throw e
    }
  }

  /** Carriers reject a country code without "+": 919876543210 -> +919876543210. */
  internal fun dialable(address: String): String {
    val a = address.trim()
    return if (Regex("91[6-9]\\d{9}").matches(a)) "+$a" else a
  }

  data class SendResult(
    val uri: Uri?,
    val row: SmsStore.Row?,
    val address: String,
    val diagnostic: String?,
  )

  /**
   * Queues an SMS with both sent and delivery PendingIntents. While default app we store it
   * ourselves: OUTBOX now (STATUS_PENDING), then SENT/FAILED and DELIVERED from verified reports.
   */
  fun sendDetailed(context: Context, address: String, body: String, subId: Int): SendResult {
    val to = dialable(address)
    require(to.isNotEmpty()) { "address is empty" }
    require(body.isNotEmpty()) { "body is empty" }
    val app = context.applicationContext
    // Always attempt the insert and let Android's SmsProvider accept or reject it;
    // Telephony.Sms.getDefaultSmsPackage() can return null on Samsung even when ROLE_SMS is held.
    val stored = SmsStore.insertOutboxDetailed(app, to, body, subId)
    dispatch(app, to, body, subId, stored.uri, nextAttempt())
    Bridge.emit(Bridge.EVENT_RECEIVED)
    return SendResult(stored.uri, stored.row, to, stored.diagnostic)
  }

  fun send(context: Context, address: String, body: String, subId: Int): Uri? =
    sendDetailed(context, address, body, subId).uri

  /**
   * Safely retries a FAILED or pending (OUTBOX/QUEUED) SMS row by reusing the same row (no
   * duplicates, no ledger changes). Allows picking either SIM via [subIdOverride].
   */
  fun retry(context: Context, messageId: Long, subIdOverride: Int = -1): Boolean {
    val app = context.applicationContext
    if (!SmsStore.isDefault(app)) throw IllegalStateException("Pawket must be the default SMS app to retry (${SmsStore.defaultStatus(app)})")
    if (messageId <= 0L) return false
    if (!inFlightRetries.add(messageId)) return false
    try {
      val uri = ContentUris.withAppendedId(Telephony.Sms.CONTENT_URI, messageId)
      val row = SmsStore.byUri(app, uri) ?: return false
      if (!DeliveryStatus.canRetry(row.type, SmsStore.TYPE_FAILED, SmsStore.TYPE_OUTBOX, SmsStore.TYPE_QUEUED, messageId, emptySet())) {
        return false
      }
      val targetSub = if (subIdOverride >= 0) subIdOverride else row.subId
      if (SmsStore.resetForRetry(app, uri, targetSub) <= 0) return false
      clearAttempt(app, messageId)
      Bridge.emit(Bridge.EVENT_CHANGED)
      dispatch(app, row.address, row.body, targetSub, uri, nextAttempt())
      Bridge.emit(Bridge.EVENT_CHANGED)
      return true
    } finally {
      inFlightRetries.remove(messageId)
    }
  }
}

class SmsSentReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != SmsSender.ACTION_SENT) return
    val uri = intent.getStringExtra(SmsSender.EXTRA_URI)?.let { Uri.parse(it) }
    val msgId = uri?.let { try { ContentUris.parseId(it) } catch (_: Exception) { -1L } } ?: -1L
    val part = intent.getIntExtra(SmsSender.EXTRA_PART, 0)
    val parts = intent.getIntExtra(SmsSender.EXTRA_PARTS, 1)
    val attempt = intent.getLongExtra(SmsSender.EXTRA_ATTEMPT, 0L)
    val subId = intent.getIntExtra(SmsSender.EXTRA_SUB_ID, -1)
    val address = intent.getStringExtra(SmsSender.EXTRA_ADDRESS).orEmpty()
    val errorCode = intent.getIntExtra("errorCode", resultCode)
    val ok = resultCode == Activity.RESULT_OK
    val reason = DeliveryStatus.sentErrorReason(resultCode, errorCode)
    val app = context.applicationContext

    if (ok) {
      if (uri != null && msgId > 0L) {
        val agg = SmsSender.recordSentPart(app, msgId, attempt, part, parts, DeliveryStatus.STATUS_COMPLETE)
        if (agg == null) return // stale or unknown retry attempt
        SmsSender.updateDiag(
          app,
          msgId,
          mapOf(
            "subId" to subId,
            "attempt" to attempt,
            "sentResultCode" to resultCode,
            "sentErrorCode" to errorCode,
            "sentReason" to reason,
            "sentAt" to System.currentTimeMillis(),
          ),
        )
        if (agg == DeliveryStatus.STATUS_COMPLETE) {
          SmsStore.setType(app, uri, SmsStore.TYPE_SENT, onlyIfType = SmsStore.TYPE_OUTBOX)
          SmsStore.byUri(app, uri)?.threadId?.let { tid ->
            Notifier.updateOutgoingStatus(app, tid, address, msgId, ok = true, reason = null, subId = subId)
          }
          Bridge.emit(Bridge.EVENT_CHANGED)
        }
      }
      return
    }

    Log.w("PawketSms", "part $part/$parts failed: result=$resultCode error=$errorCode ($reason)")
    if (msgId > 0L) {
      val agg = SmsSender.recordSentPart(app, msgId, attempt, part, parts, DeliveryStatus.STATUS_FAILED)
      if (agg == null) return // stale or unknown retry attempt
      SmsSender.clearAttempt(app, msgId)
      SmsSender.updateDiag(
        app,
        msgId,
        mapOf(
          "subId" to subId,
          "attempt" to attempt,
          "sentResultCode" to resultCode,
          "sentErrorCode" to errorCode,
          "sentReason" to reason,
          "sentAt" to System.currentTimeMillis(),
        ),
      )
    }
    val firstFailure = if (uri != null) {
      SmsStore.setStatus(app, uri, DeliveryStatus.STATUS_FAILED)
      SmsStore.setType(app, uri, SmsStore.TYPE_FAILED, errorCode = errorCode, notType = SmsStore.TYPE_FAILED) > 0
    } else {
      part == 0
    }
    if (firstFailure) {
      val threadId = uri?.let { SmsStore.byUri(app, it)?.threadId }
      if (threadId != null && msgId > 0L && Notifier.hasActiveConversation(app, threadId)) {
        Notifier.updateOutgoingStatus(app, threadId, address, msgId, ok = false, reason = reason, subId = subId)
      } else {
        Notifier.ensureChannels(app)
        Notifier.showSendFailed(app, address, threadId, reason)
      }
    }
    Bridge.emit(Bridge.EVENT_CHANGED)
  }
}

/** Handles Android telephony carrier delivery reports (offline, no polling or network). */
class SmsDeliveredReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != SmsSender.ACTION_DELIVERED) return
    val uri = intent.getStringExtra(SmsSender.EXTRA_URI)?.let { Uri.parse(it) } ?: return
    val msgId = try { ContentUris.parseId(uri) } catch (_: Exception) { -1L }
    if (msgId <= 0L) return
    val part = intent.getIntExtra(SmsSender.EXTRA_PART, 0)
    val parts = intent.getIntExtra(SmsSender.EXTRA_PARTS, 1)
    val attempt = intent.getLongExtra(SmsSender.EXTRA_ATTEMPT, 0L)
    val subId = intent.getIntExtra(SmsSender.EXTRA_SUB_ID, -1)
    val app = context.applicationContext

    val pdu = intent.getByteArrayExtra("pdu")
    val pduPresent = pdu != null && pdu.isNotEmpty()
    val format = intent.getStringExtra("format")
    var isStatusReport = false
    var tpStatus: Int? = null
    if (pduPresent) {
      try {
        val msg = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !format.isNullOrEmpty()) {
          SmsMessage.createFromPdu(pdu, format)
        } else {
          @Suppress("DEPRECATION")
          SmsMessage.createFromPdu(pdu)
        }
        isStatusReport = msg?.isStatusReportMessage == true
        tpStatus = msg?.status
      } catch (e: Exception) {
        Log.w("PawketSms", "could not parse delivery PDU", e)
      }
    }

    val verified = DeliveryStatus.isVerifiedDelivery(pduPresent, isStatusReport, format, tpStatus)
    val mapped = DeliveryStatus.deliveryStatusFromReport(pduPresent, isStatusReport, format, tpStatus)
    val now = System.currentTimeMillis()

    // Ignore stale callbacks from an earlier attempt before touching diagnostics or status.
    val expected = SmsSender.currentAttempt(app, "pawket_delivery_parts", msgId)
    if (expected == null || !DeliveryStatus.isCurrentAttempt(expected.attempt, attempt)) return

    // Always record raw callback evidence for message details (even when unverified).
    SmsSender.updateDiag(
      app,
      msgId,
      mapOf(
        "subId" to subId,
        "attempt" to attempt,
        "deliveryResultCode" to resultCode,
        "reportFormat" to (format ?: "unknown"),
        "rawStatus" to (tpStatus ?: -1),
        "isStatusReport" to isStatusReport,
        "pduPresent" to pduPresent,
        "verified" to verified,
        "deliveryCallbackAt" to now,
      ),
    )

    if (mapped == DeliveryStatus.STATUS_NONE) {
      Bridge.emit(Bridge.EVENT_CHANGED)
      return
    }

    val agg = SmsSender.recordDeliveryPart(app, msgId, attempt, part, parts, mapped) ?: return
    if (agg == DeliveryStatus.STATUS_COMPLETE) {
      SmsSender.updateDiag(app, msgId, mapOf("deliveredAt" to now))
    }
    if (agg != DeliveryStatus.STATUS_NONE) {
      SmsStore.setStatus(app, uri, agg)
      Bridge.emit(Bridge.EVENT_CHANGED)
    }
  }
}

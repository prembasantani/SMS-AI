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

object SmsSender {
  private const val TAG = "PawketSms"
  const val ACTION_SENT = "com.prem.pawket.sms.SENT"
  const val ACTION_DELIVERED = "com.prem.pawket.sms.DELIVERED"
  const val EXTRA_URI = "uri"
  const val EXTRA_PART = "part"
  const val EXTRA_PARTS = "parts"
  const val EXTRA_ADDRESS = "address"
  const val EXTRA_ATTEMPT = "attempt"

  private const val PREFS_DELIVERY = "pawket_delivery_parts"
  private const val PREFS_SENT = "pawket_sent_parts"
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

  internal fun initAttempt(context: Context, msgId: Long, attempt: Long, totalParts: Int) {
    val encoded = DeliveryStatus.encode(attempt, totalParts, emptyMap())
    prefs(context, PREFS_DELIVERY).edit().putString("msg_$msgId", encoded).apply()
    prefs(context, PREFS_SENT).edit().putString("msg_$msgId", encoded).apply()
  }

  internal fun clearAttempt(context: Context, msgId: Long) {
    prefs(context, PREFS_DELIVERY).edit().remove("msg_$msgId").apply()
    prefs(context, PREFS_SENT).edit().remove("msg_$msgId").apply()
  }

  internal fun currentAttempt(context: Context, name: String, msgId: Long): DeliveryStatus.Decoded? =
    DeliveryStatus.decode(prefs(context, name).getString("msg_$msgId", null))

  internal fun recordSentPart(context: Context, msgId: Long, attempt: Long, part: Int, totalParts: Int, status: Int): Int? {
    synchronized(this) {
      val cur = currentAttempt(context, PREFS_SENT, msgId)
      if (cur != null && !DeliveryStatus.isCurrentAttempt(cur.attempt, attempt)) return null
      val decoded = cur ?: DeliveryStatus.Decoded(attempt, totalParts, LinkedHashMap())
      decoded.parts[part] = status
      val agg = DeliveryStatus.aggregate(decoded.totalParts, decoded.parts)
      if (agg == DeliveryStatus.STATUS_COMPLETE || agg == DeliveryStatus.STATUS_FAILED) {
        prefs(context, PREFS_SENT).edit().remove("msg_$msgId").apply()
      } else {
        prefs(context, PREFS_SENT).edit().putString("msg_$msgId", DeliveryStatus.encode(decoded.attempt, decoded.totalParts, decoded.parts)).apply()
      }
      return agg
    }
  }

  internal fun recordDeliveryPart(context: Context, msgId: Long, attempt: Long, part: Int, totalParts: Int, status: Int): Int? {
    synchronized(this) {
      val cur = currentAttempt(context, PREFS_DELIVERY, msgId)
      if (cur != null && !DeliveryStatus.isCurrentAttempt(cur.attempt, attempt)) return null
      val decoded = cur ?: DeliveryStatus.Decoded(attempt, totalParts, LinkedHashMap())
      decoded.parts[part] = status
      val agg = DeliveryStatus.aggregate(decoded.totalParts, decoded.parts)
      if (agg == DeliveryStatus.STATUS_COMPLETE || agg == DeliveryStatus.STATUS_FAILED) {
        prefs(context, PREFS_DELIVERY).edit().remove("msg_$msgId").apply()
      } else {
        prefs(context, PREFS_DELIVERY).edit().putString("msg_$msgId", DeliveryStatus.encode(decoded.attempt, decoded.totalParts, decoded.parts)).apply()
      }
      return agg
    }
  }

  private fun dispatch(app: Context, to: String, body: String, subId: Int, uri: Uri?, attempt: Long) {
    val mgr = manager(app, subId)
    val parts = mgr.divideMessage(body)
    val msgId = uri?.let { try { ContentUris.parseId(it) } catch (_: Exception) { -1L } } ?: -1L
    val key = if (msgId > 0L) msgId.toString() else "n$attempt"
    if (msgId > 0L) initAttempt(app, msgId, attempt, parts.size)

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
      }
      sent += PendingIntent.getBroadcast(app, "s:$key:$attempt:$i".hashCode(), sentIntent, flags)

      val deliveredIntent = Intent(app, SmsDeliveredReceiver::class.java).apply {
        action = ACTION_DELIVERED
        data = Uri.parse("pawket://delivered/$key/$attempt/$i")
        uri?.let { putExtra(EXTRA_URI, it.toString()) }
        putExtra(EXTRA_PART, i)
        putExtra(EXTRA_PARTS, parts.size)
        putExtra(EXTRA_ATTEMPT, attempt)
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
      if (msgId > 0L) clearAttempt(app, msgId)
      uri?.let {
        SmsStore.setType(app, it, SmsStore.TYPE_FAILED)
        SmsStore.setStatus(app, it, DeliveryStatus.STATUS_FAILED)
      }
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
   * ourselves: OUTBOX now (STATUS_PENDING), then SENT/FAILED and DELIVERED from callbacks.
   */
  fun sendDetailed(context: Context, address: String, body: String, subId: Int): SendResult {
    val to = dialable(address)
    require(to.isNotEmpty()) { "address is empty" }
    require(body.isNotEmpty()) { "body is empty" }
    val app = context.applicationContext
    val stored = if (SmsStore.isDefault(app)) {
      SmsStore.insertOutboxDetailed(app, to, body, subId)
    } else {
      val defPkg = SmsStore.defaultSmsPackage(app) ?: "none"
      SmsStore.StoreResult(null, null, "Not default SMS app (default=$defPkg, self=${app.packageName})")
    }
    dispatch(app, to, body, subId, stored.uri, nextAttempt())
    Bridge.emit(Bridge.EVENT_RECEIVED)
    return SendResult(stored.uri, stored.row, to, stored.diagnostic)
  }

  fun send(context: Context, address: String, body: String, subId: Int): Uri? =
    sendDetailed(context, address, body, subId).uri

  /**
   * Safely retries a FAILED system SMS row by reusing the same row (no duplicates, no ledger changes).
   * Guards against double taps, concurrent retries, and non-FAILED rows.
   */
  fun retry(context: Context, messageId: Long): Boolean {
    val app = context.applicationContext
    if (!SmsStore.isDefault(app)) throw IllegalStateException("Pawket must be the default SMS app to retry")
    if (messageId <= 0L) return false
    if (!inFlightRetries.add(messageId)) return false
    try {
      val uri = ContentUris.withAppendedId(Telephony.Sms.CONTENT_URI, messageId)
      val row = SmsStore.byUri(app, uri) ?: return false
      if (row.type != SmsStore.TYPE_FAILED) return false
      if (SmsStore.resetForRetry(app, uri, row.subId) <= 0) return false
      clearAttempt(app, messageId)
      Bridge.emit(Bridge.EVENT_CHANGED)
      dispatch(app, row.address, row.body, row.subId, uri, nextAttempt())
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
    val address = intent.getStringExtra(SmsSender.EXTRA_ADDRESS).orEmpty()
    val ok = resultCode == Activity.RESULT_OK
    val app = context.applicationContext

    if (ok) {
      if (uri != null && msgId > 0L) {
        val agg = SmsSender.recordSentPart(app, msgId, attempt, part, parts, DeliveryStatus.STATUS_COMPLETE)
        if (agg == DeliveryStatus.STATUS_COMPLETE) {
          SmsStore.setType(app, uri, SmsStore.TYPE_SENT, onlyIfType = SmsStore.TYPE_OUTBOX)
          Bridge.emit(Bridge.EVENT_CHANGED)
        }
      }
      return
    }

    val errorCode = intent.getIntExtra("errorCode", resultCode)
    Log.w("PawketSms", "part $part/$parts failed: result=$resultCode error=$errorCode")
    if (msgId > 0L) {
      val agg = SmsSender.recordSentPart(app, msgId, attempt, part, parts, DeliveryStatus.STATUS_FAILED)
      if (agg == null) return // stale retry attempt
      SmsSender.clearAttempt(app, msgId)
    }
    val firstFailure = if (uri != null) {
      SmsStore.setStatus(app, uri, DeliveryStatus.STATUS_FAILED)
      SmsStore.setType(app, uri, SmsStore.TYPE_FAILED, errorCode = errorCode, notType = SmsStore.TYPE_FAILED) > 0
    } else {
      part == 0
    }
    if (firstFailure) {
      val threadId = uri?.let { SmsStore.byUri(app, it)?.threadId }
      Notifier.ensureChannels(app)
      Notifier.showSendFailed(app, address, threadId)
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
    val app = context.applicationContext

    val pdu = intent.getByteArrayExtra("pdu")
    val format = intent.getStringExtra("format")
    val tpStatus: Int? = if (pdu != null) {
      try {
        val msg = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !format.isNullOrEmpty()) {
          SmsMessage.createFromPdu(pdu, format)
        } else {
          @Suppress("DEPRECATION")
          SmsMessage.createFromPdu(pdu)
        }
        msg?.status
      } catch (e: Exception) {
        Log.w("PawketSms", "could not parse delivery PDU", e)
        null
      }
    } else null

    val mapped = when {
      tpStatus != null -> DeliveryStatus.fromTpStatus(tpStatus)
      resultCode == Activity.RESULT_OK -> DeliveryStatus.STATUS_NONE // report missing PDU; keep unknown instead of inventing Delivered
      else -> DeliveryStatus.STATUS_NONE
    }
    if (mapped == DeliveryStatus.STATUS_NONE) return

    val agg = SmsSender.recordDeliveryPart(app, msgId, attempt, part, parts, mapped) ?: return
    if (agg != DeliveryStatus.STATUS_NONE) {
      SmsStore.setStatus(app, uri, agg)
      Bridge.emit(Bridge.EVENT_CHANGED)
    }
  }
}

package com.prem.khata.sms

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.telephony.SmsManager
import android.telephony.SubscriptionManager
import android.util.Log

object SmsSender {
  private const val TAG = "KhataSms"
  const val ACTION_SENT = "com.prem.khata.sms.SENT"
  const val EXTRA_URI = "uri"
  const val EXTRA_PART = "part"
  const val EXTRA_PARTS = "parts"
  const val EXTRA_ADDRESS = "address"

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

  /**
   * Queues an SMS. While default app we must store it ourselves: OUTBOX now, then SENT or FAILED
   * from the per-part sent callbacks. When not default, the system stores it.
   */
  fun send(context: Context, address: String, body: String, subId: Int): Uri? {
    val to = address.trim()
    require(to.isNotEmpty()) { "address is empty" }
    require(body.isNotEmpty()) { "body is empty" }
    val app = context.applicationContext
    val mgr = manager(app, subId)
    val parts = mgr.divideMessage(body)
    val uri = if (SmsStore.isDefault(app)) SmsStore.insertOutbox(app, to, body, subId) else null
    val key = uri?.let { ContentUris.parseId(it).toString() } ?: "n${System.nanoTime()}"

    val flags = PendingIntent.FLAG_UPDATE_CURRENT or
      (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
    val sent = ArrayList<PendingIntent>(parts.size)
    parts.indices.forEach { i ->
      // Explicit component; mutable only so the radio can add its error-code extra.
      val intent = Intent(app, SmsSentReceiver::class.java).apply {
        action = ACTION_SENT
        data = Uri.parse("khata://sent/$key/$i")
        uri?.let { putExtra(EXTRA_URI, it.toString()) }
        putExtra(EXTRA_PART, i)
        putExtra(EXTRA_PARTS, parts.size)
        putExtra(EXTRA_ADDRESS, to)
      }
      sent += PendingIntent.getBroadcast(app, (key + i).hashCode(), intent, flags)
    }
    try {
      if (parts.size == 1) {
        mgr.sendTextMessage(to, null, parts[0], sent[0], null)
      } else {
        mgr.sendMultipartTextMessage(to, null, parts, sent, null)
      }
    } catch (e: Exception) {
      Log.e(TAG, "send failed", e)
      uri?.let { SmsStore.setType(app, it, SmsStore.TYPE_FAILED) }
      Bridge.emit(Bridge.EVENT_CHANGED)
      throw e
    }
    Bridge.emit(Bridge.EVENT_RECEIVED)
    return uri
  }
}

class SmsSentReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != SmsSender.ACTION_SENT) return
    val uri = intent.getStringExtra(SmsSender.EXTRA_URI)?.let { Uri.parse(it) }
    val part = intent.getIntExtra(SmsSender.EXTRA_PART, 0)
    val parts = intent.getIntExtra(SmsSender.EXTRA_PARTS, 1)
    val address = intent.getStringExtra(SmsSender.EXTRA_ADDRESS).orEmpty()
    val ok = resultCode == Activity.RESULT_OK
    val app = context.applicationContext

    if (ok) {
      // Mark SENT on the last part unless an earlier part already failed.
      if (uri != null && part == parts - 1) {
        SmsStore.setType(app, uri, SmsStore.TYPE_SENT, onlyIfType = SmsStore.TYPE_OUTBOX)
        Bridge.emit(Bridge.EVENT_CHANGED)
      }
      return
    }

    val errorCode = intent.getIntExtra("errorCode", resultCode)
    Log.w("KhataSms", "part $part/$parts failed: result=$resultCode error=$errorCode")
    val firstFailure = if (uri != null) {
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

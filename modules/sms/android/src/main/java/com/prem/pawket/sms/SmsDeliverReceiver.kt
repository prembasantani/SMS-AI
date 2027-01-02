package com.prem.pawket.sms

import android.content.BroadcastReceiver
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.provider.Telephony
import android.util.Log
import java.util.concurrent.Executors

/**
 * SMS_DELIVER: only the default SMS app receives this, and if it does not store the message,
 * the message is lost. Order: 1) write to the system provider, 2) notify, 3) tell JS if alive.
 */
class SmsDeliverReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.SMS_DELIVER_ACTION) return
    val pending = goAsync()
    val app = context.applicationContext
    EXECUTOR.execute {
      try {
        handle(app, intent)
      } catch (e: Exception) {
        Log.e(TAG, "SMS_DELIVER handling failed", e)
      } finally {
        pending.finish()
      }
    }
  }

  private fun handle(context: Context, intent: Intent) {
    val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent)?.filterNotNull().orEmpty()
    if (parts.isEmpty()) return
    // One intent = one (possibly multipart) message; the framework already reassembled the parts.
    val first = parts[0]
    val address = first.displayOriginatingAddress ?: first.originatingAddress ?: ""
    val body = parts.joinToString("") { it.displayMessageBody ?: it.messageBody ?: "" }
    val subId = subscriptionId(intent)

    val stored = SmsStore.insertInboxDetailed(
      context = context,
      address = address,
      body = body,
      dateSent = first.timestampMillis,
      subId = subId,
      serviceCenter = first.serviceCenterAddress,
      protocol = first.protocolIdentifier,
      replyPathPresent = first.isReplyPathPresent,
    )
    val uri = stored.uri
    // If storing failed we still notify, so the text is at least seen once.
    val row = stored.row ?: uri?.let { SmsStore.byUri(context, it) }
    val messageId = uri?.let { runCatching { ContentUris.parseId(it) }.getOrNull() } ?: -1L
    val threadId = row?.threadId ?: -1L
    val date = row?.date ?: System.currentTimeMillis()

    if (!BlockList.isBlocked(context, address) && !BlockList.isMuted(context, address)) {
      Notifier.ensureChannels(context)
      val code = Otp.extract(body)
      if (code != null) {
        Notifier.showOtp(context, messageId, threadId, address, body, code, date)
      } else {
        Notifier.showMessage(context, threadId, address, body, date, subId)
      }
    }

    Bridge.emit(
      Bridge.EVENT_RECEIVED,
      Bundle().apply {
        putString("id", if (messageId > 0) messageId.toString() else null)
        putString("threadId", if (threadId > 0) threadId.toString() else null)
      },
    )
  }

  companion object {
    private const val TAG = "PawketSms"
    // Single thread keeps messages in arrival order.
    private val EXECUTOR = Executors.newSingleThreadExecutor()

    fun subscriptionId(intent: Intent): Int {
      val keys = listOf("android.telephony.extra.SUBSCRIPTION_INDEX", "subscription", "sub_id")
      for (k in keys) {
        if (intent.hasExtra(k)) {
          val v = intent.getIntExtra(k, -1)
          if (v >= 0) return v
        }
      }
      return -1
    }
  }
}

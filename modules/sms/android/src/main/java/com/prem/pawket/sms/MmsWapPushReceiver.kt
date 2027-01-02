package com.prem.pawket.sms

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import android.util.Log

/**
 * WAP_PUSH_DELIVER for MMS. Pawket does not download MMS (v1 limit), but it must not lose one
 * silently: for an M-Notification.ind it posts a notification telling the user what to do.
 */
class MmsWapPushReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.WAP_PUSH_DELIVER_ACTION) return
    val pdu = intent.getByteArrayExtra("data")
    try {
      if (pdu == null || isNotificationInd(pdu)) {
        Notifier.ensureChannels(context)
        val from = pdu?.let { fromAddress(it) }
        if (!BlockList.isBlocked(context, from)) Notifier.showMms(context, from)
      }
      // Delivery/read reports for MMS we never sent: nothing to do.
    } catch (e: Exception) {
      Log.e("PawketSms", "WAP push handling failed", e)
      Notifier.showMms(context, null)
    }
  }

  companion object {
    private const val X_MMS_MESSAGE_TYPE = 0x8C
    private const val M_NOTIFICATION_IND = 0x82
    private const val FROM = 0x89
    private const val ADDRESS_PRESENT = 0x80

    /** The PDU starts with X-Mms-Message-Type; anything other than notification-ind is a report. */
    fun isNotificationInd(pdu: ByteArray): Boolean {
      if (pdu.size < 2) return true // unknown: tell the user rather than drop it
      if ((pdu[0].toInt() and 0xFF) != X_MMS_MESSAGE_TYPE) return true
      return (pdu[1].toInt() and 0xFF) == M_NOTIFICATION_IND
    }

    /** Best effort: From = 0x89, value-length, 0x80 (address-present), text, 0x00. Display only. */
    fun fromAddress(pdu: ByteArray): String? {
      var i = 0
      while (i < pdu.size - 3) {
        if ((pdu[i].toInt() and 0xFF) == FROM) {
          var j = i + 1
          var len = pdu[j].toInt() and 0xFF
          j++
          if (len == 31 && j < pdu.size) { // length-quote + uintvar; From is never that long, skip one byte
            len = pdu[j].toInt() and 0x7F; j++
          }
          if (j < pdu.size && (pdu[j].toInt() and 0xFF) == ADDRESS_PRESENT) {
            j++
            // Encoded-string-value may carry value-length + charset before the text; skip non-printables.
            var skipped = 0
            while (j < pdu.size && skipped < 5 && (pdu[j].toInt() and 0xFF).let { it < 0x20 || it >= 0x7F }) { j++; skipped++ }
            val start = j
            while (j < pdu.size && pdu[j].toInt() != 0) j++
            if (j > start && len in 2..120) {
              val s = String(pdu, start, j - start, Charsets.UTF_8)
              return s.substringBefore("/TYPE=").trim().ifEmpty { null }
            }
          }
        }
        i++
      }
      return null
    }
  }
}

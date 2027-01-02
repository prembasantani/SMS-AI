package com.prem.pawket.sms

import android.app.Service
import android.content.Intent
import android.os.IBinder
import android.telephony.TelephonyManager
import android.util.Log
import kotlin.concurrent.thread

/** "Reply with a quick message" from the incoming-call screen. Only telephony can start it. */
class RespondViaMessageService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action != TelephonyManager.ACTION_RESPOND_VIA_MESSAGE) {
      stopSelf(startId)
      return START_NOT_STICKY
    }
    val (addresses, uriBody) = Addresses.parse(intent.data)
    val text = intent.getStringExtra(Intent.EXTRA_TEXT) ?: uriBody
    val subId = SmsDeliverReceiver.subscriptionId(intent)
    thread(name = "pawket-respond") {
      try {
        if (!text.isNullOrBlank()) {
          addresses.forEach { addr ->
            try {
              SmsSender.send(this, addr, text, subId)
            } catch (e: Exception) {
              Log.e("PawketSms", "respond-via-message failed", e)
              Notifier.ensureChannels(this)
              Notifier.showSendFailed(this, addr, null)
            }
          }
        }
      } finally {
        stopSelf(startId)
      }
    }
    return START_NOT_STICKY
  }
}

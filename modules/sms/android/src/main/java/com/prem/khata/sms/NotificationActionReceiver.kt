package com.prem.khata.sms

import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PersistableBundle
import android.widget.Toast

/** Notification buttons. Not exported; runs even when the app UI/JS is not running. */
class NotificationActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val app = context.applicationContext
    val messageId = intent.getLongExtra(EXTRA_MESSAGE_ID, -1L)
    val threadId = intent.getLongExtra(EXTRA_THREAD_ID, -1L)
    when (intent.action) {
      ACTION_COPY -> {
        val code = intent.getStringExtra(EXTRA_CODE) ?: return
        val cm = app.getSystemService(ClipboardManager::class.java) ?: return
        val clip = ClipData.newPlainText("OTP", code)
        // Hides the code in the Android 13+ clipboard preview (ClipDescription.EXTRA_IS_SENSITIVE).
        clip.description.extras = PersistableBundle().apply {
          putBoolean("android.content.extra.IS_SENSITIVE", true)
        }
        cm.setPrimaryClip(clip)
        // Android 13+ shows its own "copied" confirmation.
        if (Build.VERSION.SDK_INT < 33) Toast.makeText(app, "Copied $code", Toast.LENGTH_SHORT).show()
        if (messageId > 0) SmsStore.markRead(app, messageId)
        Notifier.cancelOtp(app, messageId)
        Bridge.emit(Bridge.EVENT_CHANGED)
      }
      ACTION_DELETE -> {
        if (messageId <= 0) return
        val n = SmsStore.delete(app, listOf(messageId))
        if (n == 0 && !SmsStore.isDefault(app)) {
          Toast.makeText(app, "SMS AI is not the default SMS app, cannot delete", Toast.LENGTH_LONG).show()
          return
        }
        Notifier.cancelOtp(app, messageId)
        Bridge.emit(Bridge.EVENT_CHANGED)
      }
      ACTION_MARK_READ -> {
        if (threadId > 0) SmsStore.markThreadRead(app, threadId)
        Notifier.cancelThread(app, threadId)
        Bridge.emit(Bridge.EVENT_CHANGED)
      }
    }
  }

  companion object {
    const val ACTION_COPY = "com.prem.khata.sms.COPY"
    const val ACTION_DELETE = "com.prem.khata.sms.DELETE"
    const val ACTION_MARK_READ = "com.prem.khata.sms.MARK_READ"
    const val EXTRA_CODE = "code"
    const val EXTRA_MESSAGE_ID = "messageId"
    const val EXTRA_THREAD_ID = "threadId"
  }
}

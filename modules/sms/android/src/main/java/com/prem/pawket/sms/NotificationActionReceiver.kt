package com.prem.pawket.sms

import android.Manifest
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.PersistableBundle
import android.telephony.SubscriptionManager
import android.util.Log
import android.widget.Toast
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat
import java.util.concurrent.Executors

/** Notification buttons & inline reply. Not exported; runs even when the app UI/JS is not running. */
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
          Toast.makeText(app, "Pawket is not the default SMS app, cannot delete", Toast.LENGTH_LONG).show()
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
      ACTION_DISMISSED -> {
        // Swiping away the notification clears its stored conversation so the next SMS starts fresh.
        Notifier.clearThreadHistory(app, threadId)
      }
      ACTION_RETRY_REPLY -> {
        val address = intent.getStringExtra(EXTRA_ADDRESS).orEmpty()
        val body = intent.getStringExtra(EXTRA_BODY).orEmpty()
        if (!InlineReply.canReplyTo(address) || body.isBlank()) return
        val pending = goAsync()
        REPLY_EXECUTOR.execute {
          try {
            handleRetryReply(app, threadId, messageId, address, body)
          } catch (e: Exception) {
            Log.e(TAG, "retry reply failed", e)
            Notifier.ensureChannels(app)
            Notifier.showSendFailed(app, address, threadId.takeIf { it > 0 }, e.message)
          } finally {
            pending.finish()
          }
        }
      }
      ACTION_REPLY -> {
        val replyText = InlineReply.normalizeReplyText(
          RemoteInput.getResultsFromIntent(intent)?.getCharSequence(KEY_REPLY_TEXT),
        ) ?: return
        val address = intent.getStringExtra(EXTRA_ADDRESS).orEmpty()
        if (!InlineReply.canReplyTo(address)) return
        val token = intent.getStringExtra(EXTRA_REPLY_TOKEN).orEmpty()
        val dedupeKey = "$threadId|$token|$replyText"
        synchronized(RECENT_REPLIES) {
          if (!InlineReply.claimKey(RECENT_REPLIES, dedupeKey)) return
        }
        val pending = goAsync()
        REPLY_EXECUTOR.execute {
          try {
            handleInlineReply(app, threadId, address, replyText)
          } catch (e: Exception) {
            Log.e(TAG, "inline reply failed", e)
            Notifier.ensureChannels(app)
            Notifier.showSendFailed(app, address, threadId.takeIf { it > 0 }, e.message)
          } finally {
            pending.finish()
          }
        }
      }
    }
  }

  private fun handleInlineReply(app: Context, threadId: Long, address: String, replyText: String) {
    val (subId, simLabel) = Notifier.resolveReplySim(app)
    val now = System.currentTimeMillis()
    val localId = "out_${now}_${replyText.hashCode()}"

    // Immediately show "Sending…" inside the SAME notification so RemoteInput never spins forever.
    var history = Notifier.loadThreadHistory(app, threadId)
    history = InlineReply.appendAndCap(
      history,
      InlineReply.NotifMsg(
        id = localId,
        msgId = -1L,
        text = replyText,
        at = now,
        fromMe = true,
        status = InlineReply.STATUS_SENDING,
        simLabel = simLabel,
      ),
    )
    Notifier.updateThreadReply(app, threadId, address, history, failedRetry = null, silent = true)

    if (!SmsStore.isDefault(app)) {
      val updated = InlineReply.updateStatus(history, matchId = localId, newStatus = "${InlineReply.STATUS_FAILED} · Not default SMS app", simLabel = simLabel)
      Notifier.updateThreadReply(app, threadId, address, updated, failedRetry = Notifier.FailedRetryInfo(-1L, replyText, subId), silent = false)
      return
    }
    if (ContextCompat.checkSelfPermission(app, Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) {
      val updated = InlineReply.updateStatus(history, matchId = localId, newStatus = "${InlineReply.STATUS_FAILED} · SMS permission missing", simLabel = simLabel)
      Notifier.updateThreadReply(app, threadId, address, updated, failedRetry = Notifier.FailedRetryInfo(-1L, replyText, subId), silent = false)
      return
    }
    try {
      val res = SmsSender.sendDetailed(app, address, replyText, subId)
      val msgId = res.row?.id ?: -1L
      val updated = InlineReply.updateStatus(history, matchId = localId, newMsgId = msgId, newStatus = InlineReply.STATUS_SENDING, simLabel = simLabel)
      Notifier.updateThreadReply(app, threadId, address, updated, failedRetry = null, silent = true)
      if (threadId > 0) SmsStore.markThreadRead(app, threadId)
      Bridge.emit(Bridge.EVENT_CHANGED)
    } catch (e: Exception) {
      val reason = e.message?.takeIf { it.isNotBlank() } ?: e.javaClass.simpleName
      val updated = InlineReply.updateStatus(history, matchId = localId, newStatus = "${InlineReply.STATUS_FAILED} · $reason", simLabel = simLabel)
      Notifier.updateThreadReply(app, threadId, address, updated, failedRetry = Notifier.FailedRetryInfo(-1L, replyText, subId), silent = false)
    }
  }

  private fun handleRetryReply(app: Context, threadId: Long, messageId: Long, address: String, body: String) {
    val (subId, simLabel) = Notifier.resolveReplySim(app)
    if (messageId > 0L) {
      val ok = try {
        SmsSender.retry(app, messageId, subId)
      } catch (e: Exception) {
        val reason = e.message?.takeIf { it.isNotBlank() } ?: e.javaClass.simpleName
        Notifier.updateOutgoingStatus(app, threadId, address, messageId, false, reason, subId)
        return
      }
      if (ok) {
        val cur = Notifier.loadThreadHistory(app, threadId)
        val updated = InlineReply.updateStatus(cur, matchMsgId = messageId, newStatus = InlineReply.STATUS_SENDING, simLabel = simLabel)
        Notifier.updateThreadReply(app, threadId, address, updated, failedRetry = null, silent = true)
        Bridge.emit(Bridge.EVENT_CHANGED)
        return
      }
    }
    handleInlineReply(app, threadId, address, body)
  }

  companion object {
    private const val TAG = "PawketSms"
    private val REPLY_EXECUTOR = Executors.newSingleThreadExecutor()
    private val RECENT_REPLIES = LinkedHashSet<String>()

    const val ACTION_COPY = "com.prem.pawket.sms.COPY"
    const val ACTION_DELETE = "com.prem.pawket.sms.DELETE"
    const val ACTION_MARK_READ = "com.prem.pawket.sms.MARK_READ"
    const val ACTION_REPLY = "com.prem.pawket.sms.REPLY"
    const val ACTION_RETRY_REPLY = "com.prem.pawket.sms.RETRY_REPLY"
    const val ACTION_DISMISSED = "com.prem.pawket.sms.NOTIF_DISMISSED"
    const val KEY_REPLY_TEXT = "reply_text"
    const val EXTRA_CODE = "code"
    const val EXTRA_MESSAGE_ID = "messageId"
    const val EXTRA_THREAD_ID = "threadId"
    const val EXTRA_ADDRESS = "address"
    const val EXTRA_SUB_ID = "subId"
    const val EXTRA_BODY = "body"
    const val EXTRA_REPLY_TOKEN = "replyToken"
  }
}

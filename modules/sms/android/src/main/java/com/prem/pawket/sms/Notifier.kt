package com.prem.pawket.sms

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.util.Log
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat

object Notifier {
  private const val TAG = "PawketSms"

  const val CH_MESSAGES = "pawket_messages"
  const val CH_OTP = "pawket_otp"
  const val CH_MMS = "pawket_mms"
  const val CH_ALERTS = "pawket_alerts"
  const val CH_REMINDERS = "pawket_reminders"

  // Notifications are keyed by (tag, id); the id is constant per kind.
  private const val ID_THREAD = 1
  private const val ID_OTP = 2
  private const val ID_MMS = 3
  private const val ID_FAILED = 4
  private const val ID_REMINDER = 5

  fun threadTag(threadId: Long) = "thread:$threadId"
  fun otpTag(messageId: Long) = "otp:$messageId"
  fun reminderTag(id: String) = "reminder:$id"

  fun ensureChannels(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = context.getSystemService(NotificationManager::class.java) ?: return
    fun ch(id: String, name: String, importance: Int, desc: String) =
      NotificationChannel(id, name, importance).apply { description = desc }
    nm.createNotificationChannels(
      listOf(
        ch(CH_MESSAGES, "Messages", NotificationManager.IMPORTANCE_HIGH, "New SMS"),
        ch(CH_OTP, "One-time codes", NotificationManager.IMPORTANCE_HIGH, "OTP messages with Copy and Delete"),
        ch(CH_MMS, "Picture messages (MMS)", NotificationManager.IMPORTANCE_DEFAULT, "MMS that Pawket cannot show"),
        ch(CH_ALERTS, "Send failures", NotificationManager.IMPORTANCE_HIGH, "Messages that could not be sent"),
        ch(CH_REMINDERS, "Reminders and budgets", NotificationManager.IMPORTANCE_DEFAULT, "Bills, EMIs and spend limits"),
      )
    )
  }

  private fun canPost(context: Context): Boolean {
    if (Build.VERSION.SDK_INT >= 33 &&
      ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) return false
    return NotificationManagerCompat.from(context).areNotificationsEnabled()
  }

  private fun post(context: Context, tag: String, id: Int, n: android.app.Notification) {
    if (!canPost(context)) return
    try {
      NotificationManagerCompat.from(context).notify(tag, id, n)
    } catch (e: SecurityException) {
      Log.w(TAG, "notify denied", e)
    }
  }

  fun cancelThread(context: Context, threadId: Long) =
    NotificationManagerCompat.from(context).cancel(threadTag(threadId), ID_THREAD)

  fun cancelOtp(context: Context, messageId: Long) =
    NotificationManagerCompat.from(context).cancel(otpTag(messageId), ID_OTP)

  fun cancelReminder(context: Context, id: String) =
    NotificationManagerCompat.from(context).cancel(reminderTag(id), ID_REMINDER)

  private fun immutable() = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
  private fun mutable() = PendingIntent.FLAG_UPDATE_CURRENT or
    (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)

  /** Opens the app (via ComposeActivity) at a thread. */
  fun openIntent(context: Context, threadId: Long?, address: String?): PendingIntent {
    val i = Intent(context, ComposeActivity::class.java).apply {
      action = ComposeActivity.ACTION_OPEN
      data = Uri.parse("pawket://open/${threadId ?: 0}")
      threadId?.let { putExtra(ComposeActivity.EXTRA_THREAD_ID, it) }
      address?.let { putExtra(ComposeActivity.EXTRA_ADDRESS, it) }
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    return PendingIntent.getActivity(context, (threadId ?: 0L).toInt(), i, immutable())
  }

  private fun actionIntent(context: Context, action: String, key: String, fill: Intent.() -> Unit): PendingIntent {
    val i = Intent(context, NotificationActionReceiver::class.java).apply {
      this.action = action
      data = Uri.parse("pawket://action/$action/$key")
      fill()
    }
    return PendingIntent.getBroadcast(context, key.hashCode(), i, immutable())
  }

  private fun replyIntent(context: Context, key: String, fill: Intent.() -> Unit): PendingIntent {
    val i = Intent(context, NotificationActionReceiver::class.java).apply {
      action = NotificationActionReceiver.ACTION_REPLY
      data = Uri.parse("pawket://action/${NotificationActionReceiver.ACTION_REPLY}/$key")
      fill()
    }
    return PendingIntent.getBroadcast(context, "reply:$key".hashCode(), i, mutable())
  }

  private fun smallIcon() = R.drawable.pawket_ic_notification

  /** One notification per conversation, listing its unread messages. Adds inline Reply for phone numbers only. */
  fun showMessage(context: Context, threadId: Long, address: String, body: String, date: Long, subId: Int = -1) {
    val name = Addresses.contactName(context, address) ?: address
    val sender = Person.Builder().setName(name).setKey(address).build()
    val style = NotificationCompat.MessagingStyle(Person.Builder().setName("You").build())
    val unread = if (threadId > 0) try {
      SmsStore.unreadInbox(context, threadId, 6).reversed()
    } catch (e: Exception) {
      emptyList()
    } else emptyList()
    if (unread.isEmpty()) {
      style.addMessage(body, date, sender)
    } else {
      unread.forEach { style.addMessage(it.body, it.date, sender) }
    }

    // bank and card alerts lead with what happened; expanding shows the whole message
    val money = MoneyAlert.headline(address, body)
    val builder = NotificationCompat.Builder(context, CH_MESSAGES)
      .setSmallIcon(smallIcon())
      .setContentTitle(money?.title ?: name)
      .setContentText(money?.let { listOf(it.detail, name).filter { s -> s.isNotEmpty() }.joinToString(" · ") } ?: body)
      .setStyle(if (money != null) NotificationCompat.BigTextStyle().bigText(body).setSummaryText(name) else style)
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPublicVersion(
        NotificationCompat.Builder(context, CH_MESSAGES)
          .setSmallIcon(smallIcon())
          .setContentTitle("New message")
          .build()
      )
      .setWhen(date)
      .setShowWhen(true)
      .setAutoCancel(true)
      .setContentIntent(openIntent(context, threadId.takeIf { it > 0 }, address))

    if (InlineReply.canReplyTo(address)) {
      val remoteInput = RemoteInput.Builder(NotificationActionReceiver.KEY_REPLY_TEXT)
        .setLabel("Reply")
        .build()
      val replyAction = NotificationCompat.Action.Builder(
        0,
        "Reply",
        replyIntent(context, "r${threadId}_$date") {
          putExtra(NotificationActionReceiver.EXTRA_THREAD_ID, threadId)
          putExtra(NotificationActionReceiver.EXTRA_ADDRESS, address)
          putExtra(NotificationActionReceiver.EXTRA_SUB_ID, subId)
          putExtra(NotificationActionReceiver.EXTRA_REPLY_TOKEN, "${threadId}_$date")
        },
      )
        .addRemoteInput(remoteInput)
        .setAllowGeneratedReplies(false)
        .build()
      builder.addAction(replyAction)
    }

    val n = builder
      .addAction(
        0, "Mark read",
        actionIntent(context, NotificationActionReceiver.ACTION_MARK_READ, "t$threadId") {
          putExtra(NotificationActionReceiver.EXTRA_THREAD_ID, threadId)
        },
      )
      .build()
    post(context, threadTag(threadId), ID_THREAD, n)
  }

  /** OTP: the code big, with Copy and Delete. Works with the app process cold-started by the receiver. */
  fun showOtp(context: Context, messageId: Long, threadId: Long, address: String, body: String, code: String, date: Long) {
    val from = Addresses.contactName(context, address) ?: address
    val spaced = if (code.length >= 6) code.chunked(code.length / 2).joinToString(" ") else code

    fun views(layout: Int) = RemoteViews(context.packageName, layout).apply {
      setTextViewText(R.id.pawket_otp_code, spaced)
      setTextViewText(R.id.pawket_otp_from, "OTP from $from")
      setTextViewText(R.id.pawket_otp_body, body)
      setContentDescription(R.id.pawket_otp_code, code.toCharArray().joinToString(" "))
    }

    val n = NotificationCompat.Builder(context, CH_OTP)
      .setSmallIcon(smallIcon())
      .setContentTitle(code)
      .setContentText("OTP from $from")
      .setSubText("OTP")
      .setCustomContentView(views(R.layout.pawket_notification_otp))
      .setCustomBigContentView(views(R.layout.pawket_notification_otp_big))
      .setStyle(NotificationCompat.DecoratedCustomViewStyle())
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPublicVersion(
        NotificationCompat.Builder(context, CH_OTP)
          .setSmallIcon(smallIcon())
          .setContentTitle("OTP received")
          .setContentText("Unlock to see the code")
          .build()
      )
      .setWhen(date)
      .setShowWhen(true)
      .setAutoCancel(true)
      .setContentIntent(openIntent(context, threadId.takeIf { it > 0 }, address))
      .addAction(
        0, "Copy",
        actionIntent(context, NotificationActionReceiver.ACTION_COPY, "c$messageId") {
          putExtra(NotificationActionReceiver.EXTRA_CODE, code)
          putExtra(NotificationActionReceiver.EXTRA_MESSAGE_ID, messageId)
          putExtra(NotificationActionReceiver.EXTRA_THREAD_ID, threadId)
        },
      )
      .addAction(
        0, "Delete",
        actionIntent(context, NotificationActionReceiver.ACTION_DELETE, "d$messageId") {
          putExtra(NotificationActionReceiver.EXTRA_MESSAGE_ID, messageId)
          putExtra(NotificationActionReceiver.EXTRA_THREAD_ID, threadId)
        },
      )
      .build()
    post(context, otpTag(messageId), ID_OTP, n)
  }

  fun showMms(context: Context, from: String?) {
    val who = from?.let { Addresses.contactName(context, it) ?: it } ?: "someone"
    val text = "Picture message (MMS) from $who. Pawket cannot download MMS. " +
      "To see it, make Google Messages the default SMS app for a moment, then switch back."
    val n = NotificationCompat.Builder(context, CH_MMS)
      .setSmallIcon(smallIcon())
      .setContentTitle("MMS from $who not shown")
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setCategory(NotificationCompat.CATEGORY_MESSAGE)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setAutoCancel(true)
      .setContentIntent(openIntent(context, null, from))
      .build()
    post(context, "mms:${System.currentTimeMillis()}", ID_MMS, n)
  }

  fun showSendFailed(context: Context, address: String, threadId: Long?, reason: String? = null) {
    val name = Addresses.contactName(context, address) ?: address
    val why = reason?.takeIf { it.isNotBlank() }?.let { "$it. " } ?: ""
    val n = NotificationCompat.Builder(context, CH_ALERTS)
      .setSmallIcon(smallIcon())
      .setContentTitle("Message not sent")
      .setContentText("To $name. ${why}Open Pawket to retry.")
      .setStyle(NotificationCompat.BigTextStyle().bigText("To $name. ${why}Open Pawket to retry."))
      .setCategory(NotificationCompat.CATEGORY_ERROR)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setContentIntent(openIntent(context, threadId, address))
      .build()
    post(context, "failed:$address", ID_FAILED, n)
  }

  fun showReminder(context: Context, id: String, title: String, body: String) {
    val n = NotificationCompat.Builder(context, CH_REMINDERS)
      .setSmallIcon(smallIcon())
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setAutoCancel(true)
      .setContentIntent(openIntent(context, null, null))
      .build()
    post(context, reminderTag(id), ID_REMINDER, n)
  }
}

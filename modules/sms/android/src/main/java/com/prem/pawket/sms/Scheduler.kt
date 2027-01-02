package com.prem.pawket.sms

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.util.Log
import org.json.JSONObject

/**
 * Local notifications at a time. Entries are persisted so BootReceiver can re-arm them; alarms
 * do not survive a reboot. A reminder that fell due while the phone was off fires at boot.
 */
object Scheduler {
  private const val PREFS = "pawket_alarms"
  private const val ACTION_FIRE = "com.prem.pawket.sms.ALARM"
  private const val EXTRA_ID = "id"

  private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun schedule(context: Context, id: String, at: Long, title: String, body: String) {
    val app = context.applicationContext
    cancelAlarm(app, id)
    if (at <= System.currentTimeMillis()) {
      prefs(app).edit().remove(id).apply()
      Notifier.ensureChannels(app)
      Notifier.showReminder(app, id, title, body)
      return
    }
    val json = JSONObject().put("at", at).put("title", title).put("body", body).toString()
    prefs(app).edit().putString(id, json).apply()
    arm(app, id, at)
  }

  fun cancel(context: Context, id: String) {
    val app = context.applicationContext
    prefs(app).edit().remove(id).apply()
    cancelAlarm(app, id)
    Notifier.cancelReminder(app, id)
  }

  fun rearmAll(context: Context) {
    val app = context.applicationContext
    val now = System.currentTimeMillis()
    prefs(app).all.forEach { (id, v) ->
      val o = try { JSONObject(v as String) } catch (e: Exception) { null } ?: return@forEach
      val at = o.optLong("at")
      if (at <= now) fire(app, id) else arm(app, id, at)
    }
  }

  fun fire(context: Context, id: String) {
    val p = prefs(context)
    val o = p.getString(id, null)?.let { try { JSONObject(it) } catch (e: Exception) { null } } ?: return
    p.edit().remove(id).apply()
    Notifier.ensureChannels(context)
    Notifier.showReminder(context, id, o.optString("title"), o.optString("body"))
  }

  private fun pendingIntent(context: Context, id: String, flags: Int): PendingIntent? {
    val i = Intent(context, AlarmReceiver::class.java).apply {
      action = ACTION_FIRE
      data = Uri.parse("pawket://alarm/" + Uri.encode(id))
      putExtra(EXTRA_ID, id)
    }
    return PendingIntent.getBroadcast(context, id.hashCode(), i, flags or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun arm(context: Context, id: String, at: Long) {
    val am = context.getSystemService(AlarmManager::class.java) ?: return
    val pi = pendingIntent(context, id, PendingIntent.FLAG_UPDATE_CURRENT) ?: return
    val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
    try {
      if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
      else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
    } catch (e: SecurityException) {
      Log.w("PawketSms", "exact alarm denied, using inexact", e)
      am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
    }
  }

  private fun cancelAlarm(context: Context, id: String) {
    val am = context.getSystemService(AlarmManager::class.java) ?: return
    pendingIntent(context, id, PendingIntent.FLAG_NO_CREATE)?.let { am.cancel(it); it.cancel() }
  }

  internal fun idFrom(intent: Intent): String? = intent.getStringExtra(EXTRA_ID)
  internal const val FIRE = ACTION_FIRE
}

class AlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Scheduler.FIRE) return
    Scheduler.idFrom(intent)?.let { Scheduler.fire(context.applicationContext, it) }
  }
}

class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED, "android.intent.action.QUICKBOOT_POWERON" ->
        Scheduler.rearmAll(context.applicationContext)
    }
  }
}

package com.prem.khata.sms

import android.Manifest
import android.app.Activity
import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import android.provider.Telephony
import android.telephony.SubscriptionManager
import androidx.core.content.ContextCompat
import expo.modules.interfaces.permissions.PermissionsStatus
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class GetMessagesOptions : Record {
  @Field val sinceDate: Double = 0.0
  @Field val beforeDate: Double = 0.0
  @Field val limit: Int = 500
}

class KhataSmsModule : Module() {
  private var rolePromise: Promise? = null

  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("E_NO_CONTEXT", "React context is not available", null)

  override fun definition() = ModuleDefinition {
    Name("KhataSms")

    Events(Bridge.EVENT_RECEIVED, Bridge.EVENT_CHANGED, Bridge.EVENT_LAUNCH)

    OnCreate {
      Bridge.attach(this@KhataSmsModule)
      appContext.reactContext?.let { Notifier.ensureChannels(it) }
    }

    OnDestroy {
      Bridge.detach(this@KhataSmsModule)
    }

    AsyncFunction("isDefaultSmsApp") {
      SmsStore.isDefault(context)
    }

    AsyncFunction("requestDefaultSmsApp") { promise: Promise ->
      val ctx = context
      if (SmsStore.isDefault(ctx)) {
        promise.resolve(true)
        return@AsyncFunction
      }
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("E_NO_ACTIVITY", "No foreground activity to show the default-app prompt", null)
        return@AsyncFunction
      }
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val rm = ctx.getSystemService(RoleManager::class.java)
        if (rm == null || !rm.isRoleAvailable(RoleManager.ROLE_SMS)) {
          promise.resolve(false)
          return@AsyncFunction
        }
        rm.createRequestRoleIntent(RoleManager.ROLE_SMS)
      } else {
        @Suppress("DEPRECATION")
        Intent(Telephony.Sms.Intents.ACTION_CHANGE_DEFAULT)
          .putExtra(Telephony.Sms.Intents.EXTRA_PACKAGE_NAME, ctx.packageName)
      }
      rolePromise?.resolve(SmsStore.isDefault(ctx))
      rolePromise = promise
      try {
        activity.startActivityForResult(intent, REQUEST_ROLE)
      } catch (e: Exception) {
        rolePromise = null
        promise.reject("E_ROLE_REQUEST", "Could not open the default SMS app prompt: ${e.message}", e)
      }
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _: Activity, payload ->
      if (payload.requestCode == REQUEST_ROLE) {
        val p = rolePromise
        rolePromise = null
        p?.resolve(appContext.reactContext?.let { SmsStore.isDefault(it) } ?: false)
      }
    }

    /** Fallback when the role dialog no longer appears (user declined it twice). */
    AsyncFunction("openDefaultAppsSettings") {
      val i = Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        context.startActivity(i)
      } catch (e: Exception) {
        context.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    }

    AsyncFunction("requestPermissions") { promise: Promise ->
      val perms = requiredPermissions()
      val manager = appContext.permissions
      if (manager == null) {
        promise.resolve(hasAll())
        return@AsyncFunction
      }
      try {
        manager.askForPermissions({ result ->
          promise.resolve(perms.all { result[it]?.status == PermissionsStatus.GRANTED })
        }, *perms)
      } catch (e: IllegalStateException) {
        promise.reject("E_PERMISSIONS_BUSY", e.message ?: "Another permission request is in progress", e)
      }
    }

    AsyncFunction("hasPermissions") {
      hasAll()
    }

    AsyncFunction("getMessages") { options: GetMessagesOptions ->
      val ctx = context
      if (!granted(Manifest.permission.READ_SMS)) return@AsyncFunction emptyList<Map<String, Any>>()
      val where = mutableListOf<String>()
      val args = mutableListOf<String>()
      val since = options.sinceDate.toLong()
      val before = options.beforeDate.toLong()
      if (since > 0) { where += "${Telephony.Sms.DATE} > ?"; args += since.toString() }
      if (before > 0) { where += "${Telephony.Sms.DATE} < ?"; args += before.toString() }
      val limit = options.limit.coerceIn(1, 5000)
      SmsStore.query(ctx, where.joinToString(" AND ").ifEmpty { null }, args.toTypedArray().ifEmpty { null }, limit)
        .mapNotNull { r ->
          val type = SmsStore.typeName(r.type) ?: return@mapNotNull null
          mapOf(
            "id" to r.id.toString(),
            "threadId" to r.threadId.toString(),
            "address" to r.address,
            "body" to r.body,
            "date" to r.date.toDouble(),
            "read" to r.read,
            "type" to type,
            "subId" to r.subId,
          )
        }
    }

    AsyncFunction("sendSms") { address: String, body: String, subId: Int ->
      if (!granted(Manifest.permission.SEND_SMS)) throw CodedException("E_PERMISSION", "SEND_SMS not granted", null)
      try {
        SmsSender.send(context, address, body, subId)
      } catch (e: IllegalArgumentException) {
        throw CodedException("E_INVALID", e.message ?: "invalid message", e)
      } catch (e: Exception) {
        throw CodedException("E_SEND", e.message ?: "send failed", e)
      }
      Unit
    }

    AsyncFunction("markThreadRead") { threadId: String ->
      val id = threadId.toLongOrNull() ?: return@AsyncFunction
      SmsStore.markThreadRead(context, id)
      Notifier.cancelThread(context, id)
    }

    AsyncFunction("deleteMessages") { ids: List<String> ->
      val longs = ids.mapNotNull { it.toLongOrNull() }
      val n = SmsStore.delete(context, longs)
      longs.forEach { Notifier.cancelOtp(context, it) }
      n
    }

    AsyncFunction("getSims") {
      val ctx = context
      if (!granted(Manifest.permission.READ_PHONE_STATE)) return@AsyncFunction emptyList<Map<String, Any>>()
      val sm = ctx.getSystemService(SubscriptionManager::class.java) ?: return@AsyncFunction emptyList<Map<String, Any>>()
      try {
        sm.activeSubscriptionInfoList.orEmpty().map { s ->
          mapOf(
            "subId" to s.subscriptionId,
            "slot" to s.simSlotIndex,
            "label" to (s.displayName?.toString()?.takeIf { it.isNotBlank() } ?: s.carrierName?.toString() ?: "SIM ${s.simSlotIndex + 1}"),
          )
        }
      } catch (e: SecurityException) {
        emptyList()
      }
    }

    AsyncFunction("lookupContacts") { addresses: List<String> ->
      val ctx = context
      val out = HashMap<String, String>()
      if (!granted(Manifest.permission.READ_CONTACTS)) return@AsyncFunction out
      addresses.distinct().take(2000).forEach { a ->
        Addresses.contactName(ctx, a)?.let { out[a] = it }
      }
      out
    }

    AsyncFunction("setBlockedSenders") { addresses: List<String> ->
      BlockList.set(context, addresses)
    }

    AsyncFunction("scheduleNotification") { id: String, atMillis: Double, title: String, body: String ->
      Scheduler.schedule(context, id, atMillis.toLong(), title, body)
    }

    AsyncFunction("cancelNotification") { id: String ->
      Scheduler.cancel(context, id)
    }

    /** Returns and clears the pending compose/open target, or null. */
    Function("consumeLaunchTarget") {
      val t = LaunchTargets.consume() ?: return@Function null
      mapOf(
        "addresses" to t.addresses,
        "body" to t.body,
        "threadId" to t.threadId?.toString(),
      )
    }
  }

  private fun granted(p: String): Boolean {
    val ctx = appContext.reactContext ?: return false
    return ContextCompat.checkSelfPermission(ctx, p) == PackageManager.PERMISSION_GRANTED
  }

  private fun requiredPermissions(): Array<String> {
    val list = mutableListOf(
      Manifest.permission.READ_SMS,
      Manifest.permission.RECEIVE_SMS,
      Manifest.permission.SEND_SMS,
      Manifest.permission.READ_CONTACTS,
      Manifest.permission.READ_PHONE_STATE,
    )
    if (Build.VERSION.SDK_INT >= 33) list += Manifest.permission.POST_NOTIFICATIONS
    return list.toTypedArray()
  }

  private fun hasAll(): Boolean = requiredPermissions().all { granted(it) }

  companion object {
    private const val REQUEST_ROLE = 0x4B48 // "KH"
  }
}

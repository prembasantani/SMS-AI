package com.prem.pawket.sms

import android.Manifest
import android.app.Activity
import android.app.role.RoleManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.provider.Telephony
import android.telephony.SubscriptionManager
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationManagerCompat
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

class PawketSmsModule : Module() {
  /** A pending SMS-role request. detailed = requestDefaultSmsAppDetailed (string result). */
  private class RoleRequest(val promise: Promise, val detailed: Boolean, val startedAt: Long)

  private var roleRequest: RoleRequest? = null

  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw CodedException("E_NO_CONTEXT", "React context is not available", null)

  override fun definition() = ModuleDefinition {
    Name("PawketSms")

    Events(Bridge.EVENT_RECEIVED, Bridge.EVENT_CHANGED, Bridge.EVENT_LAUNCH)

    OnCreate {
      Bridge.attach(this@PawketSmsModule)
      appContext.reactContext?.let { Notifier.ensureChannels(it) }
    }

    OnDestroy {
      Bridge.detach(this@PawketSmsModule)
    }

    AsyncFunction("isDefaultSmsApp") {
      SmsStore.isDefault(context)
    }

    AsyncFunction("requestDefaultSmsApp") { promise: Promise ->
      startRoleRequest(promise, detailed = false)
    }.runOnQueue(Queues.MAIN)

    /** 'granted' | 'denied' | 'unavailable' */
    AsyncFunction("requestDefaultSmsAppDetailed") { promise: Promise ->
      startRoleRequest(promise, detailed = true)
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _: Activity, payload ->
      if (payload.requestCode == REQUEST_ROLE) {
        val r = roleRequest ?: return@OnActivityResult
        roleRequest = null
        finishRoleRequest(r)
      }
    }

    /** Settings > Apps > this app (App info), where Permissions live. */
    AsyncFunction("openAppDetails") {
      val ctx = context
      val i = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", ctx.packageName, null))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        ctx.startActivity(i)
      } catch (e: Exception) {
        ctx.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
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

    /**
     * One system dialog batch for SMS, contacts, phone and (33+) notifications. Resolves
     * { sms, contacts, phone, notifications } each 'granted' | 'denied' | 'blocked'.
     */
    AsyncFunction("requestRuntimePermissions") { promise: Promise ->
      val perms: List<String> = RUNTIME_GROUPS.values.flatten().filter { it != POST_NOTIFICATIONS || Build.VERSION.SDK_INT >= 33 }
      val manager = appContext.permissions
      val activity = appContext.currentActivity
      val before: Map<String, Boolean> = perms.associateWith { p -> activity?.let { rationale(it, p) } ?: false }
      if (manager == null || activity == null) {
        promise.resolve(runtimeResults(before))
        return@AsyncFunction
      }
      try {
        manager.askForPermissions({ _ ->
          // Classify from the live permission state (the batch result can be empty if interrupted).
          val out = runtimeResults(before)
          markAsked(perms)
          promise.resolve(out)
        }, *perms.toTypedArray())
      } catch (e: IllegalStateException) {
        promise.reject("E_PERMISSIONS_BUSY", e.message ?: "Another permission request is in progress", e)
      }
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
          val diag = SmsSender.getDeliveryDiag(ctx, r.id)
          val delivTime = SmsSender.getDeliveryTime(ctx, r.id)
          val m = HashMap<String, Any>(12)
          m["id"] = r.id.toString()
          m["threadId"] = r.threadId.toString()
          m["address"] = r.address
          m["body"] = r.body
          m["date"] = r.date.toDouble()
          m["read"] = r.read
          m["type"] = type
          m["subId"] = r.subId
          m["deliveryStatus"] = DeliveryStatus.statusName(r.status)
          if (delivTime != null) m["deliveryTime"] = delivTime.toDouble()
          if (diag != null) m["deliveryDiag"] = diag
          m
        }
    }

    AsyncFunction("sendSms") { address: String, body: String, subId: Int ->
      if (!granted(Manifest.permission.SEND_SMS)) throw CodedException("E_PERMISSION", "SEND_SMS not granted", null)
      try {
        val res = SmsSender.sendDetailed(context, address, body, subId)
        val row = res.row
        return@AsyncFunction if (row != null) {
          mapOf("id" to row.id.toString(), "threadId" to row.threadId.toString(), "address" to row.address, "date" to row.date.toDouble(), "subId" to row.subId)
        } else {
          mapOf(
            "id" to "",
            "threadId" to "",
            "address" to res.address,
            "date" to System.currentTimeMillis().toDouble(),
            "subId" to subId,
            "saveError" to (res.diagnostic ?: "insert returned null with no exception"),
          )
        }
      } catch (e: IllegalArgumentException) {
        throw CodedException("E_INVALID", e.message ?: "invalid message", e)
      } catch (e: Exception) {
        throw CodedException("E_SEND", e.message ?: "send failed", e)
      }
    }

    AsyncFunction("retrySms") { messageId: String, subId: Int ->
      if (!granted(Manifest.permission.SEND_SMS)) throw CodedException("E_PERMISSION", "SEND_SMS not granted", null)
      val id = messageId.toLongOrNull() ?: throw CodedException("E_INVALID", "invalid message id", null)
      try {
        SmsSender.retry(context, id, subId)
      } catch (e: IllegalStateException) {
        throw CodedException("E_RETRY", e.message ?: "cannot retry message", e)
      } catch (e: Exception) {
        throw CodedException("E_SEND", e.message ?: "retry failed", e)
      }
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
        val defaultSms = try {
          SubscriptionManager.getDefaultSmsSubscriptionId().let {
            if (it >= 0 && it != SubscriptionManager.INVALID_SUBSCRIPTION_ID) it else -1
          }
        } catch (_: Exception) { -1 }
        val defaultData = try {
          SubscriptionManager.getDefaultDataSubscriptionId().let {
            if (it >= 0 && it != SubscriptionManager.INVALID_SUBSCRIPTION_ID) it else -1
          }
        } catch (_: Exception) { -1 }
        sm.activeSubscriptionInfoList.orEmpty().map { s ->
          mapOf(
            "subId" to s.subscriptionId,
            "slot" to s.simSlotIndex,
            "label" to (s.displayName?.toString()?.takeIf { it.isNotBlank() } ?: s.carrierName?.toString() ?: "SIM ${s.simSlotIndex + 1}"),
            "isDefaultSms" to (s.subscriptionId == defaultSms),
            "isDefaultData" to (s.subscriptionId == defaultData),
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

    /** Every phone number in the phone book, from all synced accounts. */
    AsyncFunction("listContacts") {
      val out = ArrayList<Map<String, String>>()
      if (granted(Manifest.permission.READ_CONTACTS)) {
        context.contentResolver.query(
          android.provider.ContactsContract.CommonDataKinds.Phone.CONTENT_URI, arrayOf(android.provider.ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, android.provider.ContactsContract.CommonDataKinds.Phone.NUMBER), null, null, "${android.provider.ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} COLLATE LOCALIZED ASC"
        )?.use { c ->
          while (c.moveToNext()) {
            val name = c.getString(0) ?: continue
            val number = c.getString(1) ?: continue
            out += mapOf("name" to name, "number" to number)
          }
        }
      }
      out
    }

    AsyncFunction("setBlockedSenders") { addresses: List<String> ->
      BlockList.set(context, addresses)
    }

    AsyncFunction("setMutedSenders") { addresses: List<String> ->
      BlockList.setMuted(context, addresses)
    }

    AsyncFunction("markMessageUnread") { messageId: String ->
      val id = messageId.toLongOrNull() ?: return@AsyncFunction
      SmsStore.markUnread(context, id)
    }

    AsyncFunction("scheduleNotification") { id: String, atMillis: Double, title: String, body: String ->
      Scheduler.schedule(context, id, atMillis.toLong(), title, body)
    }

    AsyncFunction("cancelNotification") { id: String ->
      Scheduler.cancel(context, id)
    }

    /** True when a notification or sms: link launch target is waiting to be opened. */
    Function("hasLaunchTarget") {
      LaunchTargets.hasPending()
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

  /** What the app cannot work without. Contacts, phone and notifications only add detail. */
  private fun hasAll(): Boolean =
    listOf(Manifest.permission.READ_SMS, Manifest.permission.RECEIVE_SMS, Manifest.permission.SEND_SMS).all { granted(it) }

  private fun startRoleRequest(promise: Promise, detailed: Boolean) {
    val ctx = context
    if (SmsStore.isDefault(ctx)) {
      promise.resolve(if (detailed) "granted" else true)
      return
    }
    val activity = appContext.currentActivity
    if (activity == null) {
      promise.reject("E_NO_ACTIVITY", "No foreground activity to show the default-app prompt", null)
      return
    }
    val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val rm = ctx.getSystemService(RoleManager::class.java)
      if (rm == null || !rm.isRoleAvailable(RoleManager.ROLE_SMS)) {
        promise.resolve(if (detailed) "unavailable" else false)
        return
      }
      rm.createRequestRoleIntent(RoleManager.ROLE_SMS)
    } else {
      @Suppress("DEPRECATION")
      Intent(Telephony.Sms.Intents.ACTION_CHANGE_DEFAULT)
        .putExtra(Telephony.Sms.Intents.EXTRA_PACKAGE_NAME, ctx.packageName)
    }
    roleRequest?.let { finishRoleRequest(it) }
    val request = RoleRequest(promise, detailed, SystemClock.elapsedRealtime())
    roleRequest = request
    try {
      activity.startActivityForResult(intent, REQUEST_ROLE)
    } catch (e: Exception) {
      if (roleRequest === request) roleRequest = null
      if (detailed && e is ActivityNotFoundException) {
        promise.resolve("unavailable")
      } else {
        promise.reject("E_ROLE_REQUEST", "Could not open the default SMS app prompt: ${e.message}", e)
      }
    }
  }

  private fun finishRoleRequest(r: RoleRequest) {
    val ctx = appContext.reactContext
    val isDefault = ctx?.let { SmsStore.isDefault(it) } ?: false
    if (!r.detailed) {
      r.promise.resolve(isDefault)
      return
    }
    if (isDefault || ctx == null) {
      r.promise.resolve(if (isDefault) "granted" else "denied")
      return
    }
    r.promise.resolve("denied")
  }

  private fun rationale(activity: Activity, permission: String): Boolean =
    try {
      ActivityCompat.shouldShowRequestPermissionRationale(activity, permission)
    } catch (e: Exception) {
      false
    }

  private fun askedPrefs(ctx: Context) = ctx.getSharedPreferences(PREFS_ASKED, Context.MODE_PRIVATE)

  private fun markAsked(perms: List<String>) {
    val ctx = appContext.reactContext ?: return
    val edit = askedPrefs(ctx).edit()
    perms.forEach { edit.putBoolean(it, true) }
    edit.apply()
  }

  /**
   * Per group: 'granted' if every permission is granted, else 'blocked' if any permission can no
   * longer be asked for, else 'denied'.
   * A denied permission is blocked when no rationale shows now and either it showed before this
   * request (the user just denied it a second time) or we asked before (the system skipped the dialog).
   */
  private fun runtimeResults(before: Map<String, Boolean>): Map<String, String> {
    val ctx = appContext.reactContext
    val activity = appContext.currentActivity
    val asked = ctx?.let { askedPrefs(it) }
    return RUNTIME_GROUPS.mapValues { (group, perms) ->
      if (group == "notifications" && Build.VERSION.SDK_INT < 33) {
        val on = ctx?.let { NotificationManagerCompat.from(it).areNotificationsEnabled() } ?: false
        return@mapValues if (on) "granted" else "blocked"
      }
      val denied = perms.filter { !granted(it) }
      if (denied.isEmpty()) return@mapValues "granted"
      val blocked = denied.any { p ->
        val now = activity?.let { rationale(it, p) } ?: false
        !now && (before[p] == true || asked?.getBoolean(p, false) == true)
      }
      if (blocked) "blocked" else "denied"
    }
  }

  companion object {
    private const val REQUEST_ROLE = 0x4B48 // "KH"

    private const val PREFS_ASKED = "pawket_permissions_asked"
    private const val POST_NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS"

    /** Keys are the JS result keys. POST_NOTIFICATIONS is a runtime permission only on 33+. */
    private val RUNTIME_GROUPS: Map<String, List<String>> = linkedMapOf(
      "sms" to listOf(
        Manifest.permission.READ_SMS,
        Manifest.permission.RECEIVE_SMS,
        Manifest.permission.SEND_SMS,
        Manifest.permission.RECEIVE_MMS,
      ),
      "contacts" to listOf(Manifest.permission.READ_CONTACTS),
      "phone" to listOf(Manifest.permission.READ_PHONE_STATE),
      "notifications" to listOf(POST_NOTIFICATIONS),
    )
  }
}

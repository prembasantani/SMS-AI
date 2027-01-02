package com.prem.pawket.sms

import android.app.role.RoleManager
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.provider.Telephony
import android.util.Log

/** Thin layer over the system SMS provider (the source of truth). */
object SmsStore {
  private const val TAG = "PawketSms"

  const val TYPE_INBOX = Telephony.Sms.MESSAGE_TYPE_INBOX
  const val TYPE_SENT = Telephony.Sms.MESSAGE_TYPE_SENT
  const val TYPE_DRAFT = Telephony.Sms.MESSAGE_TYPE_DRAFT
  const val TYPE_OUTBOX = Telephony.Sms.MESSAGE_TYPE_OUTBOX
  const val TYPE_FAILED = Telephony.Sms.MESSAGE_TYPE_FAILED
  const val TYPE_QUEUED = Telephony.Sms.MESSAGE_TYPE_QUEUED

  data class Row(
    val id: Long,
    val threadId: Long,
    val address: String,
    val body: String,
    val date: Long,
    val read: Boolean,
    val type: Int,
    val subId: Int,
    val status: Int = DeliveryStatus.STATUS_NONE,
  )

  data class StoreResult(
    val uri: Uri?,
    val row: Row?,
    val diagnostic: String?,
  )

  /** Pure decision logic for default SMS status (unit-testable without Robolectric). */
  internal fun decideIsDefault(
    sdkInt: Int,
    roleHeld: Boolean?,
    defaultPackage: String?,
    packageName: String,
  ): Boolean {
    if (sdkInt >= Build.VERSION_CODES.Q && roleHeld == true) return true
    return defaultPackage == packageName
  }

  fun isSmsRoleHeld(context: Context): Boolean? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      try {
        context.getSystemService(RoleManager::class.java)?.isRoleHeld(RoleManager.ROLE_SMS)
      } catch (e: Exception) {
        Log.w(TAG, "isRoleHeld(ROLE_SMS) failed", e)
        null
      }
    } else null

  fun defaultSmsPackage(context: Context): String? =
    try {
      Telephony.Sms.getDefaultSmsPackage(context)
    } catch (e: Exception) {
      "error:${e.javaClass.simpleName}:${e.message}"
    }

  /** Human-readable status showing both RoleManager.isRoleHeld(ROLE_SMS) and Telephony default package. */
  fun defaultStatus(context: Context): String {
    val role = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      try {
        val rm = context.getSystemService(RoleManager::class.java)
        if (rm == null) "null" else rm.isRoleHeld(RoleManager.ROLE_SMS).toString()
      } catch (e: Exception) {
        "error:${e.javaClass.simpleName}:${e.message}"
      }
    } else {
      "n/a(sdk=${Build.VERSION.SDK_INT})"
    }
    val defPkg = defaultSmsPackage(context) ?: "none"
    return "roleHeld=$role default=$defPkg self=${context.packageName} sdk=${Build.VERSION.SDK_INT}"
  }

  fun isDefault(context: Context): Boolean =
    decideIsDefault(
      sdkInt = Build.VERSION.SDK_INT,
      roleHeld = isSmsRoleHeld(context),
      defaultPackage = try { Telephony.Sms.getDefaultSmsPackage(context) } catch (_: Exception) { null },
      packageName = context.packageName,
    )

  private fun formatAttemptError(label: String, e: Exception): String =
    "$label failed (${e.javaClass.simpleName}: ${e.message ?: "no message"})"

  private fun tryInsert(context: Context, label: String, uri: Uri, values: ContentValues, notes: MutableList<String>): Uri? =
    try {
      val inserted = context.contentResolver.insert(uri, values)
      if (inserted == null) notes += "$label returned null"
      inserted
    } catch (e: Exception) {
      Log.e(TAG, "$label insert failed", e)
      notes += formatAttemptError(label, e)
      null
    }

  private fun readBack(context: Context, uri: Uri, notes: MutableList<String>): Row? {
    val row = try {
      byUri(context, uri)
    } catch (e: Exception) {
      Log.e(TAG, "readBack byUri failed for $uri", e)
      notes += formatAttemptError("readBack($uri)", e)
      null
    }
    if (row != null) return row

    // Diagnose why byUri returned null (e.g. bad projection column vs row not persisted).
    val id = try { ContentUris.parseId(uri) } catch (_: Exception) { -1L }
    if (id <= 0L) {
      notes += "readBack: invalid id from uri=$uri"
      return null
    }
    val probe = try {
      context.contentResolver.query(
        Telephony.Sms.CONTENT_URI,
        arrayOf(Telephony.Sms._ID, Telephony.Sms.THREAD_ID, Telephony.Sms.TYPE),
        "${Telephony.Sms._ID}=?",
        arrayOf(id.toString()),
        null,
      )?.use { c ->
        if (c.moveToFirst()) "exists(id=${c.getLong(0)}, thread=${c.getLong(1)}, type=${c.getInt(2)})"
        else "query empty"
      } ?: "query returned null"
    } catch (e: Exception) {
      formatAttemptError("readBackProbe", e)
    }
    notes += "readBack($uri): row null; probe=$probe"
    return null
  }

  fun insertInboxDetailed(
    context: Context,
    address: String,
    body: String,
    dateSent: Long,
    subId: Int,
    serviceCenter: String?,
    protocol: Int?,
    replyPathPresent: Boolean?,
  ): StoreResult {
    val notes = mutableListOf(defaultStatus(context))
    val values = ContentValues().apply {
      put(Telephony.Sms.ADDRESS, address)
      put(Telephony.Sms.BODY, body)
      put(Telephony.Sms.DATE, System.currentTimeMillis())
      if (dateSent > 0) put(Telephony.Sms.DATE_SENT, dateSent)
      put(Telephony.Sms.READ, 0)
      put(Telephony.Sms.SEEN, 0)
      put(Telephony.Sms.TYPE, TYPE_INBOX)
      if (subId >= 0) put(Telephony.Sms.SUBSCRIPTION_ID, subId)
      serviceCenter?.let { put(Telephony.Sms.SERVICE_CENTER, it) }
      protocol?.let { put(Telephony.Sms.PROTOCOL, it) }
      replyPathPresent?.let { put(Telephony.Sms.REPLY_PATH_PRESENT, if (it) 1 else 0) }
    }
    var uri = tryInsert(context, "inbox(full)", Telephony.Sms.Inbox.CONTENT_URI, values, notes)
    if (uri == null) {
      val minimal = ContentValues().apply {
        put(Telephony.Sms.ADDRESS, address)
        put(Telephony.Sms.BODY, body)
        put(Telephony.Sms.DATE, System.currentTimeMillis())
        put(Telephony.Sms.READ, 0)
        put(Telephony.Sms.SEEN, 0)
        put(Telephony.Sms.TYPE, TYPE_INBOX)
      }
      uri = tryInsert(context, "inbox(min)", Telephony.Sms.Inbox.CONTENT_URI, minimal, notes)
        ?: tryInsert(context, "sms(inbox-min)", Telephony.Sms.CONTENT_URI, minimal, notes)
    }
    if (uri == null) {
      val diag = notes.joinToString(" | ")
      Log.e(TAG, "inbox save failed: $diag")
      return StoreResult(null, null, diag)
    }
    val row = readBack(context, uri, notes)
    val diag = if (row == null) notes.joinToString(" | ") else null
    if (diag != null) Log.e(TAG, "inbox readBack failed: $diag")
    return StoreResult(uri, row, diag)
  }

  fun insertInbox(
    context: Context,
    address: String,
    body: String,
    dateSent: Long,
    subId: Int,
    serviceCenter: String?,
    protocol: Int?,
    replyPathPresent: Boolean?,
  ): Uri? = insertInboxDetailed(context, address, body, dateSent, subId, serviceCenter, protocol, replyPathPresent).uri

  fun insertOutboxDetailed(context: Context, address: String, body: String, subId: Int): StoreResult {
    val notes = mutableListOf("${defaultStatus(context)} subId=$subId")
    val now = System.currentTimeMillis()
    val full = ContentValues().apply {
      put(Telephony.Sms.ADDRESS, address)
      put(Telephony.Sms.BODY, body)
      put(Telephony.Sms.DATE, now)
      put(Telephony.Sms.READ, 1)
      put(Telephony.Sms.SEEN, 1)
      put(Telephony.Sms.TYPE, TYPE_OUTBOX)
      put(Telephony.Sms.STATUS, DeliveryStatus.STATUS_PENDING)
      if (subId >= 0) put(Telephony.Sms.SUBSCRIPTION_ID, subId)
    }
    var uri = tryInsert(context, "outbox(full)", Telephony.Sms.Outbox.CONTENT_URI, full, notes)
    if (uri == null) {
      val minimal = ContentValues().apply {
        put(Telephony.Sms.ADDRESS, address)
        put(Telephony.Sms.BODY, body)
        put(Telephony.Sms.DATE, now)
        put(Telephony.Sms.READ, 1)
        put(Telephony.Sms.SEEN, 1)
        put(Telephony.Sms.TYPE, TYPE_OUTBOX)
      }
      uri = tryInsert(context, "outbox(min)", Telephony.Sms.Outbox.CONTENT_URI, minimal, notes)
        ?: tryInsert(context, "sms(outbox-min)", Telephony.Sms.CONTENT_URI, minimal, notes)
    }
    if (uri == null) {
      val diag = notes.joinToString(" | ")
      Log.e(TAG, "outbox save failed: $diag")
      return StoreResult(null, null, diag)
    }
    val row = readBack(context, uri, notes)
    val diag = if (row == null) notes.joinToString(" | ") else null
    if (diag != null) Log.e(TAG, "outbox readBack failed: $diag")
    return StoreResult(uri, row, diag)
  }

  fun insertOutbox(context: Context, address: String, body: String, subId: Int): Uri? =
    insertOutboxDetailed(context, address, body, subId).uri

  /** Returns rows changed. [onlyIfType] guards against overwriting a FAILED with SENT. */
  fun setType(context: Context, uri: Uri, type: Int, errorCode: Int? = null, onlyIfType: Int? = null, notType: Int? = null): Int {
    val values = ContentValues().apply {
      put(Telephony.Sms.TYPE, type)
      errorCode?.let { put(Telephony.Sms.ERROR_CODE, it) }
    }
    val where = mutableListOf<String>()
    val args = mutableListOf<String>()
    onlyIfType?.let { where += "${Telephony.Sms.TYPE}=?"; args += it.toString() }
    notType?.let { where += "${Telephony.Sms.TYPE}!=?"; args += it.toString() }
    return try {
      context.contentResolver.update(uri, values, where.joinToString(" AND ").ifEmpty { null }, args.toTypedArray().ifEmpty { null })
    } catch (e: Exception) {
      Log.e(TAG, "type update failed", e)
      0
    }
  }

  /** Updates delivery status (`Telephony.Sms.STATUS`) on the provider row. */
  fun setStatus(context: Context, uri: Uri, status: Int): Int {
    val values = ContentValues().apply {
      put(Telephony.Sms.STATUS, status)
    }
    return try {
      context.contentResolver.update(uri, values, null, null)
    } catch (e: Exception) {
      Log.w(TAG, "status update failed", e)
      0
    }
  }

  /**
   * Atomically resets a FAILED or pending (OUTBOX/QUEUED) row back to OUTBOX for safe retry
   * without inserting a duplicate. Returns 1 if claimed, 0 if the row is already SENT/INBOX/etc.
   */
  fun resetForRetry(context: Context, uri: Uri, subId: Int): Int {
    val values = ContentValues().apply {
      put(Telephony.Sms.TYPE, TYPE_OUTBOX)
      put(Telephony.Sms.STATUS, DeliveryStatus.STATUS_PENDING)
      put(Telephony.Sms.ERROR_CODE, 0)
      put(Telephony.Sms.DATE, System.currentTimeMillis())
      if (subId >= 0) put(Telephony.Sms.SUBSCRIPTION_ID, subId)
    }
    return try {
      context.contentResolver.update(
        uri,
        values,
        "${Telephony.Sms.TYPE} IN (?,?,?)",
        arrayOf(TYPE_FAILED.toString(), TYPE_OUTBOX.toString(), TYPE_QUEUED.toString()),
      )
    } catch (e: Exception) {
      Log.e(TAG, "retry reset failed", e)
      0
    }
  }

  private val PROJECTION = arrayOf(
    Telephony.Sms._ID,
    Telephony.Sms.THREAD_ID,
    Telephony.Sms.ADDRESS,
    Telephony.Sms.BODY,
    Telephony.Sms.DATE,
    Telephony.Sms.READ,
    Telephony.Sms.TYPE,
  )

  fun query(context: Context, selection: String?, args: Array<String>?, limit: Int): List<Row> {
    val out = ArrayList<Row>()
    // sub_id and status are requested only if present on this OEM build.
    var projection = if (hasSubIdColumn(context)) PROJECTION + Telephony.Sms.SUBSCRIPTION_ID else PROJECTION
    if (hasStatusColumn(context)) projection += Telephony.Sms.STATUS
    context.contentResolver.query(
      Telephony.Sms.CONTENT_URI, projection, selection, args, "${Telephony.Sms.DATE} DESC"
    )?.use { c ->
      val iSub = c.getColumnIndex(Telephony.Sms.SUBSCRIPTION_ID)
      val iStatus = c.getColumnIndex(Telephony.Sms.STATUS)
      while (c.moveToNext() && out.size < limit) {
        out += Row(
          id = c.getLong(0),
          threadId = c.getLong(1),
          address = c.getString(2).orEmpty(),
          body = c.getString(3).orEmpty(),
          date = c.getLong(4),
          read = c.getInt(5) != 0,
          type = c.getInt(6),
          subId = if (iSub >= 0 && !c.isNull(iSub)) c.getInt(iSub) else -1,
          status = if (iStatus >= 0 && !c.isNull(iStatus)) c.getInt(iStatus) else DeliveryStatus.STATUS_NONE,
        )
      }
    }
    return out
  }

  @Volatile private var subIdColumn: Boolean? = null
  @Volatile private var statusColumn: Boolean? = null

  private fun hasSubIdColumn(context: Context): Boolean {
    subIdColumn?.let { return it }
    val has = try {
      context.contentResolver.query(
        Telephony.Sms.CONTENT_URI, arrayOf(Telephony.Sms._ID, Telephony.Sms.SUBSCRIPTION_ID), "0", null, null
      )?.use { true } ?: false
    } catch (e: Exception) {
      false
    }
    subIdColumn = has
    return has
  }

  private fun hasStatusColumn(context: Context): Boolean {
    statusColumn?.let { return it }
    val has = try {
      context.contentResolver.query(
        Telephony.Sms.CONTENT_URI, arrayOf(Telephony.Sms._ID, Telephony.Sms.STATUS), "0", null, null
      )?.use { true } ?: false
    } catch (e: Exception) {
      false
    }
    statusColumn = has
    return has
  }

  fun byUri(context: Context, uri: Uri): Row? {
    val id = try { ContentUris.parseId(uri) } catch (e: Exception) { -1L }
    if (id <= 0) return null
    return query(context, "${Telephony.Sms._ID}=?", arrayOf(id.toString()), 1).firstOrNull()
  }

  fun unreadInbox(context: Context, threadId: Long, limit: Int): List<Row> =
    query(
      context,
      "${Telephony.Sms.THREAD_ID}=? AND ${Telephony.Sms.READ}=0 AND ${Telephony.Sms.TYPE}=$TYPE_INBOX",
      arrayOf(threadId.toString()),
      limit,
    )

  fun markThreadRead(context: Context, threadId: Long): Int {
    val values = ContentValues().apply {
      put(Telephony.Sms.READ, 1)
      put(Telephony.Sms.SEEN, 1)
    }
    return try {
      context.contentResolver.update(
        Telephony.Sms.CONTENT_URI, values,
        "${Telephony.Sms.THREAD_ID}=? AND (${Telephony.Sms.READ}=0 OR ${Telephony.Sms.SEEN}=0)",
        arrayOf(threadId.toString()),
      )
    } catch (e: Exception) {
      Log.w(TAG, "markThreadRead failed", e)
      0
    }
  }

  fun markRead(context: Context, id: Long) {
    val values = ContentValues().apply {
      put(Telephony.Sms.READ, 1)
      put(Telephony.Sms.SEEN, 1)
    }
    try {
      context.contentResolver.update(ContentUris.withAppendedId(Telephony.Sms.CONTENT_URI, id), values, null, null)
    } catch (e: Exception) {
      Log.w(TAG, "markRead failed", e)
    }
  }

  fun markUnread(context: Context, id: Long) {
    val values = ContentValues().apply { put(Telephony.Sms.READ, 0) }
    try {
      context.contentResolver.update(ContentUris.withAppendedId(Telephony.Sms.CONTENT_URI, id), values, null, null)
    } catch (e: Exception) {
      Log.w(TAG, "markUnread failed", e)
    }
  }

  /** Only effective while this app is the default SMS app. */
  fun delete(context: Context, ids: List<Long>): Int {
    if (ids.isEmpty() || !isDefault(context)) return 0
    var total = 0
    ids.chunked(200).forEach { chunk ->
      total += try {
        context.contentResolver.delete(
          Telephony.Sms.CONTENT_URI,
          "${Telephony.Sms._ID} IN (${chunk.joinToString(",") { "?" }})",
          chunk.map { it.toString() }.toTypedArray(),
        )
      } catch (e: Exception) {
        Log.e(TAG, "delete failed", e)
        0
      }
    }
    return total
  }

  fun typeName(type: Int): String? = when (type) {
    TYPE_INBOX -> "inbox"
    TYPE_SENT -> "sent"
    TYPE_OUTBOX, TYPE_QUEUED -> "outbox"
    TYPE_FAILED -> "failed"
    TYPE_DRAFT -> "draft"
    else -> null
  }
}

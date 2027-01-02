package com.prem.pawket.sms

import android.content.Context
import android.net.Uri
import android.os.Bundle
import android.provider.ContactsContract
import android.util.Log
import java.lang.ref.WeakReference
import java.net.URLDecoder

/** Native -> JS events. Safe to call when JS is not running (the event is dropped). */
object Bridge {
  const val EVENT_RECEIVED = "onSmsReceived"
  const val EVENT_CHANGED = "onMessagesChanged"
  const val EVENT_LAUNCH = "onLaunchTarget"

  @Volatile private var module: WeakReference<PawketSmsModule>? = null

  fun attach(m: PawketSmsModule) { module = WeakReference(m) }
  fun detach(m: PawketSmsModule) { if (module?.get() === m) module = null }

  fun emit(event: String, payload: Bundle = Bundle()) {
    val m = module?.get() ?: return
    try {
      m.sendEvent(event, payload)
    } catch (e: Exception) {
      Log.w("PawketSms", "emit $event failed", e)
    }
  }
}

/** Where the app should open, set by ComposeActivity (compose intents, notification taps). */
object LaunchTargets {
  data class Target(val addresses: List<String>, val body: String?, val threadId: Long?)

  @Volatile private var pending: Target? = null

  fun set(target: Target) {
    pending = target
    Bridge.emit(Bridge.EVENT_LAUNCH)
  }

  fun hasPending(): Boolean = pending != null

  fun consume(): Target? {
    val t = pending
    pending = null
    return t
  }
}

object Addresses {
  /** sms:+9198..,+9197..?body=hi  ->  ([+9198.., +9197..], "hi") */
  fun parse(uri: Uri?): Pair<List<String>, String?> {
    if (uri == null) return emptyList<String>() to null
    val ssp = uri.encodedSchemeSpecificPart ?: return emptyList<String>() to null
    val q = ssp.indexOf('?')
    val rawAddr = if (q >= 0) ssp.substring(0, q) else ssp
    val query = if (q >= 0) ssp.substring(q + 1) else null
    val addresses = decode(rawAddr).split(',', ';').map { it.trim() }.filter { it.isNotEmpty() }
    val body = query?.split('&')?.firstNotNullOfOrNull { kv ->
      val i = kv.indexOf('=')
      if (i > 0 && kv.substring(0, i).equals("body", ignoreCase = true)) decode(kv.substring(i + 1)) else null
    }
    return addresses to body
  }

  private fun decode(s: String): String = try {
    // URLDecoder turns '+' into space, which would break "+91..." numbers.
    URLDecoder.decode(s.replace("+", "%2B"), "UTF-8")
  } catch (e: Exception) {
    s
  }

  /** Display name from the phone book, or null. Skips alphanumeric sender ids (banks, brands). */
  fun contactName(context: Context, address: String): String? {
    if (address.isBlank() || address.any { it.isLetter() }) return null
    return try {
      val uri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(address))
      context.contentResolver.query(uri, arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME), null, null, null)
        ?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
    } catch (e: Exception) {
      null // no READ_CONTACTS yet
    }
  }
}

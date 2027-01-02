package com.prem.pawket.sms

import android.content.Context

/**
 * Senders whose messages are stored but never notify. Matching is by a normalised key so that
 * "+91 98765 43210" == "09876543210" and "VM-HDFCBK" == "AX-HDFCBK-S" (same Indian header, different route).
 */
object BlockList {
  private const val PREFS = "pawket_sms"
  private const val KEY = "blocked_keys"
  private const val KEY_MUTED = "muted_keys"

  fun key(address: String?): String {
    val a = address?.trim().orEmpty()
    if (a.isEmpty()) return ""
    val hasLetters = a.any { it.isLetter() }
    if (!hasLetters) {
      val digits = a.filter { it.isDigit() }
      return "n:" + if (digits.length >= 10) digits.takeLast(10) else digits.trimStart('0').ifEmpty { digits }
    }
    val cleaned = a.uppercase().filter { it.isLetterOrDigit() || it == '-' }
    val parts = cleaned.split('-').filter { it.isNotEmpty() }
    // TRAI format: XY-HEADER or XY-HEADER-S/T/P/G
    val core = if (parts.size >= 2 && parts[0].length == 2) parts[1] else parts.joinToString("")
    return "a:$core"
  }

  fun set(context: Context, addresses: List<String>) {
    val keys = addresses.map { key(it) }.filter { it.length > 2 }.toSet()
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putStringSet(KEY, keys).apply()
  }

  fun setMuted(context: Context, addresses: List<String>) {
    val keys = addresses.map { key(it) }.filter { it.length > 2 }.toSet()
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putStringSet(KEY_MUTED, keys).apply()
  }

  fun isMuted(context: Context, address: String?): Boolean = contains(context, KEY_MUTED, address)

  fun isBlocked(context: Context, address: String?): Boolean = contains(context, KEY, address)

  private fun contains(context: Context, pref: String, address: String?): Boolean {
    val k = key(address)
    if (k.length <= 2) return false
    val keys = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getStringSet(pref, emptySet()) ?: emptySet()
    return k in keys
  }
}

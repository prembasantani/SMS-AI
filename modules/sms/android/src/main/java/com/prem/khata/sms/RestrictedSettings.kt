package com.prem.khata.sms

import android.app.AppOpsManager
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import android.os.Process
import android.util.Log

/**
 * Android 15+ "restricted settings" (Enhanced Confirmation Mode, ECM). For an app installed from a
 * downloaded or local APK file, the system blocks the SMS permissions and the SMS role until the
 * user opens App info > ⋮ > "Allow restricted settings". That menu item only appears after the
 * system has blocked one attempt and shown its "Restricted setting" dialog.
 *
 * The system's own check (EnhancedConfirmationService in AOSP packages/modules/Permission) is not a
 * public API. It keeps its state in the app op "android:access_restricted_settings" for this app:
 *   MODE_ALLOWED  (0) = the user allowed restricted settings: not restricted
 *   MODE_IGNORED  (1) = restricted, and the system already showed its dialog (menu item available)
 *   MODE_ERRORED  (2) = restricted
 *   MODE_DEFAULT  (3) = not decided yet: restricted if the install source is a local or downloaded
 *                       file (unless the phone maker ships its own list of trusted installers)
 * Reading our own app op and install source needs no permission. Everything is guarded and falls
 * back to UNKNOWN, so an OEM change cannot crash the app.
 */
internal object RestrictedSettings {
  private const val TAG = "KhataSms"

  /** AppOpsManager.OPSTR_ACCESS_RESTRICTED_SETTINGS (the constant is hidden; the op exists since API 33). */
  private const val OP_ACCESS_RESTRICTED_SETTINGS = "android:access_restricted_settings"

  enum class State(val js: String) {
    /** Below Android 15, TV/car, or a preinstalled app: the SMS role is not restricted. */
    NOT_APPLICABLE("not_applicable"),
    /** The user allowed restricted settings for this app. */
    ALLOWED("allowed"),
    /** The SMS permissions and role are blocked until the user allows restricted settings. */
    RESTRICTED("restricted"),
    /** Android 15+, but the state could not be read or depends on the phone maker's installer list. */
    UNKNOWN("unknown"),
  }

  fun state(context: Context): State {
    if (Build.VERSION.SDK_INT < 35) return State.NOT_APPLICABLE
    return try {
      val pm = context.packageManager
      if (pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK) ||
        pm.hasSystemFeature(PackageManager.FEATURE_AUTOMOTIVE)
      ) return State.NOT_APPLICABLE
      if ((context.applicationInfo.flags and ApplicationInfo.FLAG_SYSTEM) != 0) return State.NOT_APPLICABLE

      when (opMode(context)) {
        AppOpsManager.MODE_ALLOWED -> State.ALLOWED
        AppOpsManager.MODE_IGNORED, AppOpsManager.MODE_ERRORED -> State.RESTRICTED
        AppOpsManager.MODE_DEFAULT -> when (packageSource(context)) {
          PackageInstaller.PACKAGE_SOURCE_LOCAL_FILE, PackageInstaller.PACKAGE_SOURCE_DOWNLOADED_FILE -> State.RESTRICTED
          else -> State.UNKNOWN
        }
        else -> State.UNKNOWN
      }
    } catch (e: Exception) {
      Log.w(TAG, "restricted-settings check failed", e)
      State.UNKNOWN
    }
  }

  /** Mode of our own access_restricted_settings app op, or null if it cannot be read. */
  private fun opMode(context: Context): Int? {
    if (Build.VERSION.SDK_INT < 33) return null
    return try {
      val ops = context.getSystemService(AppOpsManager::class.java) ?: return null
      ops.unsafeCheckOpNoThrow(OP_ACCESS_RESTRICTED_SETTINGS, Process.myUid(), context.packageName)
    } catch (e: Exception) {
      Log.w(TAG, "cannot read $OP_ACCESS_RESTRICTED_SETTINGS", e)
      null
    }
  }

  /** PackageInstaller.PACKAGE_SOURCE_* recorded by whoever installed us, or null. */
  private fun packageSource(context: Context): Int? {
    if (Build.VERSION.SDK_INT < 33) return null
    return try {
      context.packageManager.getInstallSourceInfo(context.packageName).packageSource
    } catch (e: Exception) {
      null
    }
  }
}

package com.prem.pawket.sms

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * Invisible entry point for SENDTO/VIEW sms:, SEND text/plain and our notification taps.
 * It records the target for JS (consumeLaunchTarget) and brings the main app to the front.
 * Extras from other apps are only used to pre-fill a draft; nothing is sent from here.
 */
class ComposeActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    try {
      record(intent)
    } finally {
      packageManager.getLaunchIntentForPackage(packageName)?.let { launch ->
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
        startActivity(launch)
      }
      finish()
    }
  }

  private fun record(intent: Intent?) {
    intent ?: return
    when (intent.action) {
      ACTION_OPEN -> {
        val threadId = intent.getLongExtra(EXTRA_THREAD_ID, -1L).takeIf { it > 0 }
        val address = intent.getStringExtra(EXTRA_ADDRESS)
        if (threadId != null || address != null) {
          LaunchTargets.set(LaunchTargets.Target(listOfNotNull(address), null, threadId))
        }
      }
      Intent.ACTION_SENDTO, Intent.ACTION_VIEW -> {
        val (addresses, uriBody) = Addresses.parse(intent.data)
        val body = intent.getStringExtra(Intent.EXTRA_TEXT) ?: intent.getStringExtra("sms_body") ?: uriBody
        LaunchTargets.set(LaunchTargets.Target(addresses, body?.take(MAX_BODY), null))
      }
      Intent.ACTION_SEND -> {
        val body = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
        if (!body.isNullOrEmpty()) LaunchTargets.set(LaunchTargets.Target(emptyList(), body.take(MAX_BODY), null))
      }
    }
  }

  companion object {
    const val ACTION_OPEN = "com.prem.pawket.sms.OPEN"
    const val EXTRA_THREAD_ID = "com.prem.pawket.sms.THREAD_ID"
    const val EXTRA_ADDRESS = "com.prem.pawket.sms.ADDRESS"
    private const val MAX_BODY = 10_000
  }
}

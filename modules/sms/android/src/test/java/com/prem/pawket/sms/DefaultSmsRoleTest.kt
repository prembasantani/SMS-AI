package com.prem.pawket.sms

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DefaultSmsRoleTest {
  private val pkg = "com.prem.pawket"

  @Test
  fun android10PlusAcceptsHeldRoleEvenWhenDefaultPackageIsNull() {
    assertTrue(SmsStore.decideIsDefault(sdkInt = 35, roleHeld = true, defaultPackage = null, packageName = pkg))
    assertTrue(SmsStore.decideIsDefault(sdkInt = 29, roleHeld = true, defaultPackage = "com.samsung.android.messaging", packageName = pkg))
  }

  @Test
  fun android10PlusFallsBackToDefaultPackageWhenRoleIsFalseOrNull() {
    assertTrue(SmsStore.decideIsDefault(sdkInt = 35, roleHeld = false, defaultPackage = pkg, packageName = pkg))
    assertTrue(SmsStore.decideIsDefault(sdkInt = 35, roleHeld = null, defaultPackage = pkg, packageName = pkg))
    assertFalse(SmsStore.decideIsDefault(sdkInt = 35, roleHeld = false, defaultPackage = null, packageName = pkg))
    assertFalse(SmsStore.decideIsDefault(sdkInt = 35, roleHeld = false, defaultPackage = "com.other.sms", packageName = pkg))
    assertFalse(SmsStore.decideIsDefault(sdkInt = 35, roleHeld = null, defaultPackage = null, packageName = pkg))
  }

  @Test
  fun android9AndBelowUseOnlyDefaultPackage() {
    assertTrue(SmsStore.decideIsDefault(sdkInt = 28, roleHeld = null, defaultPackage = pkg, packageName = pkg))
    assertFalse(SmsStore.decideIsDefault(sdkInt = 28, roleHeld = true, defaultPackage = null, packageName = pkg))
    assertFalse(SmsStore.decideIsDefault(sdkInt = 28, roleHeld = true, defaultPackage = "com.other.sms", packageName = pkg))
  }
}

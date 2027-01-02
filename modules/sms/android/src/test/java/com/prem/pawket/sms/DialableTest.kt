package com.prem.pawket.sms

import org.junit.Assert.assertEquals
import org.junit.Test

class DialableTest {
  @Test
  fun addsPlusOnlyToIndianNumbersWithCountryCode() {
    assertEquals("+919109247110", SmsSender.dialable("919109247110"))
    assertEquals("+919109247110", SmsSender.dialable("+919109247110"))
    assertEquals("9109247110", SmsSender.dialable("9109247110"))
    assertEquals("123456", SmsSender.dialable("123456"))
  }
}

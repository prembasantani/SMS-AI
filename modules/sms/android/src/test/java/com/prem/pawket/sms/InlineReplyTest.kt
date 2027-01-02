package com.prem.pawket.sms

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class InlineReplyTest {
  @Test
  fun canReplyToAllowsPhoneNumbersOnly() {
    assertTrue(InlineReply.canReplyTo("+919876543210"))
    assertTrue(InlineReply.canReplyTo("98765 43210"))
    assertTrue(InlineReply.canReplyTo("+1 (415) 555-2671"))
    assertFalse(InlineReply.canReplyTo("AD-HDFCBK"))
    assertFalse(InlineReply.canReplyTo("VK-TBSBBL-S"))
    assertFalse(InlineReply.canReplyTo("AMZNIN"))
    assertFalse(InlineReply.canReplyTo("12345"))
    assertFalse(InlineReply.canReplyTo(""))
    assertFalse(InlineReply.canReplyTo(null))
  }

  @Test
  fun normalizeReplyTextTrimsAndRejectsBlank() {
    assertEquals("On my way", InlineReply.normalizeReplyText("  On my way \n"))
    assertNull(InlineReply.normalizeReplyText(""))
    assertNull(InlineReply.normalizeReplyText("   \t\n "))
    assertNull(InlineReply.normalizeReplyText(null))
  }

  @Test
  fun chooseSubIdPrefersDefaultSmsThenDefaultDataThenActive() {
    // Phone default SMS SIM wins when valid and active
    assertEquals(1, InlineReply.chooseSubId(defaultSmsSubId = 1, defaultDataSubId = 2, activeSubIds = listOf(1, 2)))
    assertEquals(2, InlineReply.chooseSubId(defaultSmsSubId = 2, defaultDataSubId = 1, activeSubIds = listOf(1, 2)))
    // "Ask every time" (invalid default SMS) falls back to mobile data SIM
    assertEquals(2, InlineReply.chooseSubId(defaultSmsSubId = -1, defaultDataSubId = 2, activeSubIds = listOf(1, 2)))
    // Stale/inactive default SMS SIM falls back to active mobile data SIM
    assertEquals(2, InlineReply.chooseSubId(defaultSmsSubId = 9, defaultDataSubId = 2, activeSubIds = listOf(1, 2)))
    // Both invalid/inactive falls back to first active SIM
    assertEquals(1, InlineReply.chooseSubId(defaultSmsSubId = -1, defaultDataSubId = -1, activeSubIds = listOf(1, 2)))
    // Without active list, honor valid defaults directly
    assertEquals(3, InlineReply.chooseSubId(defaultSmsSubId = 3, defaultDataSubId = 4))
    assertEquals(4, InlineReply.chooseSubId(defaultSmsSubId = -1, defaultDataSubId = 4))
    assertEquals(-1, InlineReply.chooseSubId(defaultSmsSubId = -1, defaultDataSubId = -1))
  }

  @Test
  fun claimKeyDeduplicatesAndEvictsOldest() {
    val seen = LinkedHashSet<String>()
    assertTrue(InlineReply.claimKey(seen, "a", maxSize = 2))
    assertFalse(InlineReply.claimKey(seen, "a", maxSize = 2))
    assertTrue(InlineReply.claimKey(seen, "b", maxSize = 2))
    assertTrue(InlineReply.claimKey(seen, "c", maxSize = 2))
    assertEquals(2, seen.size)
    // "a" was evicted so claiming it again succeeds
    assertTrue(InlineReply.claimKey(seen, "a", maxSize = 2))
  }
}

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

  @Test
  fun conversationHistorySupportsSequentialRepliesStatusUpdatesAndRoundTrip() {
    var list = emptyList<InlineReply.NotifMsg>()
    list = InlineReply.appendAndCap(list, InlineReply.NotifMsg("in_1", 1L, "Hey are you coming?", 1000L, fromMe = false))
    list = InlineReply.appendAndCap(
      list,
      InlineReply.NotifMsg("out_1", -1L, "Yes, leaving in 5 mins!", 2000L, fromMe = true, status = InlineReply.STATUS_SENDING, simLabel = "Jio"),
    )
    list = InlineReply.appendAndCap(
      list,
      InlineReply.NotifMsg("out_2", 20L, "Long message ".repeat(30).trim(), 3000L, fromMe = true, status = InlineReply.STATUS_SENDING, simLabel = "Airtel"),
    )
    // Assign system msgId and transition first reply to Sent, second reply to Not sent
    list = InlineReply.updateStatus(list, matchId = "out_1", newMsgId = 10L, newStatus = InlineReply.STATUS_SENDING)
    list = InlineReply.updateStatus(list, matchMsgId = 10L, newStatus = InlineReply.STATUS_SENT)
    list = InlineReply.updateStatus(list, matchMsgId = 20L, newStatus = "${InlineReply.STATUS_FAILED} · No mobile network")

    val roundTripped = InlineReply.decodeThread(InlineReply.encodeThread(list))
    assertEquals(3, roundTripped.size)
    assertEquals("Hey are you coming?", roundTripped[0].text)
    assertEquals(InlineReply.STATUS_SENT, roundTripped[1].status)
    assertEquals("Jio", roundTripped[1].simLabel)
    assertTrue(InlineReply.formatOutgoingText(roundTripped[1].text, roundTripped[1].status, roundTripped[1].simLabel).contains("Jio"))
    assertTrue(roundTripped[2].text.length > 300)
    assertTrue(InlineReply.formatOutgoingText(roundTripped[2].text, roundTripped[2].status, roundTripped[2].simLabel).contains("No mobile network"))
  }

  @Test
  fun conversationHistoryCapsAtMaxKeepingNewest() {
    var list = emptyList<InlineReply.NotifMsg>()
    for (i in 1..15) {
      list = InlineReply.appendAndCap(list, InlineReply.NotifMsg("m_$i", i.toLong(), "msg $i", i * 1000L, fromMe = i % 2 == 0), max = 10)
    }
    assertEquals(10, list.size)
    assertEquals("m_6", list.first().id)
    assertEquals("m_15", list.last().id)
  }
}

package com.prem.pawket.sms

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DeliveryStatusTest {
  @Test fun mapsTpStatusConservatively() {
    assertEquals(DeliveryStatus.STATUS_COMPLETE, DeliveryStatus.fromTpStatus(0x00))
    assertEquals(DeliveryStatus.STATUS_PENDING, DeliveryStatus.fromTpStatus(0x01))
    assertEquals(DeliveryStatus.STATUS_PENDING, DeliveryStatus.fromTpStatus(0x20))
    assertEquals(DeliveryStatus.STATUS_PENDING, DeliveryStatus.fromTpStatus(0x3F))
    assertEquals(DeliveryStatus.STATUS_FAILED, DeliveryStatus.fromTpStatus(0x40))
    assertEquals(DeliveryStatus.STATUS_FAILED, DeliveryStatus.fromTpStatus(0x7F))
    assertEquals(DeliveryStatus.STATUS_NONE, DeliveryStatus.fromTpStatus(null))
    assertEquals(DeliveryStatus.STATUS_NONE, DeliveryStatus.fromTpStatus(-1))
  }

  @Test fun mapsStatusNamesForJs() {
    assertEquals("delivered", DeliveryStatus.statusName(DeliveryStatus.STATUS_COMPLETE))
    assertEquals("pending", DeliveryStatus.statusName(DeliveryStatus.STATUS_PENDING))
    assertEquals("failed", DeliveryStatus.statusName(DeliveryStatus.STATUS_FAILED))
    assertEquals("none", DeliveryStatus.statusName(DeliveryStatus.STATUS_NONE))
  }

  @Test fun aggregatesOutOfOrderMultipartCallbacks() {
    // Part 2 arrives first (delivered), message MUST stay PENDING until parts 0 and 1 confirm too.
    val parts = LinkedHashMap<Int, Int>()
    parts[2] = DeliveryStatus.STATUS_COMPLETE
    assertEquals(DeliveryStatus.STATUS_PENDING, DeliveryStatus.aggregate(3, parts))

    parts[0] = DeliveryStatus.STATUS_COMPLETE
    assertEquals(DeliveryStatus.STATUS_PENDING, DeliveryStatus.aggregate(3, parts))

    parts[1] = DeliveryStatus.STATUS_COMPLETE
    assertEquals(DeliveryStatus.STATUS_COMPLETE, DeliveryStatus.aggregate(3, parts))

    // Any permanent failure overrides remaining parts.
    parts[1] = DeliveryStatus.STATUS_FAILED
    assertEquals(DeliveryStatus.STATUS_FAILED, DeliveryStatus.aggregate(3, parts))
  }

  @Test fun emptyPartsNeverInventsDeliveredOrFailed() {
    assertEquals(DeliveryStatus.STATUS_NONE, DeliveryStatus.aggregate(2, emptyMap()))
  }

  @Test fun encodesAndDecodesRoundTrip() {
    val encoded = DeliveryStatus.encode(42L, 3, mapOf(2 to 0, 0 to 32))
    val decoded = DeliveryStatus.decode(encoded)
    assertNotNull(decoded)
    assertEquals(42L, decoded!!.attempt)
    assertEquals(3, decoded.totalParts)
    assertEquals(32, decoded.parts[0])
    assertEquals(0, decoded.parts[2])
  }

  @Test fun retryAndAttemptGuards() {
    assertTrue(DeliveryStatus.canRetry(SmsStore.TYPE_FAILED, SmsStore.TYPE_FAILED, SmsStore.TYPE_OUTBOX, SmsStore.TYPE_QUEUED, 10L, emptySet()))
    assertTrue(DeliveryStatus.canRetry(SmsStore.TYPE_OUTBOX, SmsStore.TYPE_FAILED, SmsStore.TYPE_OUTBOX, SmsStore.TYPE_QUEUED, 10L, emptySet()))
    assertTrue(DeliveryStatus.canRetry(SmsStore.TYPE_QUEUED, SmsStore.TYPE_FAILED, SmsStore.TYPE_OUTBOX, SmsStore.TYPE_QUEUED, 10L, emptySet()))
    assertFalse(DeliveryStatus.canRetry(SmsStore.TYPE_SENT, SmsStore.TYPE_FAILED, SmsStore.TYPE_OUTBOX, SmsStore.TYPE_QUEUED, 10L, emptySet()))
    assertFalse(DeliveryStatus.canRetry(SmsStore.TYPE_INBOX, SmsStore.TYPE_FAILED, SmsStore.TYPE_OUTBOX, SmsStore.TYPE_QUEUED, 10L, emptySet()))
    assertFalse(DeliveryStatus.canRetry(SmsStore.TYPE_FAILED, SmsStore.TYPE_FAILED, SmsStore.TYPE_OUTBOX, SmsStore.TYPE_QUEUED, 10L, setOf(10L)))
    assertFalse(DeliveryStatus.canRetry(SmsStore.TYPE_FAILED, SmsStore.TYPE_FAILED, SmsStore.TYPE_OUTBOX, SmsStore.TYPE_QUEUED, -1L, emptySet()))

    assertTrue(DeliveryStatus.isCurrentAttempt(5L, 5L))
    assertFalse(DeliveryStatus.isCurrentAttempt(5L, 4L))
    assertFalse(DeliveryStatus.isCurrentAttempt(5L, 0L))
    assertFalse(DeliveryStatus.isCurrentAttempt(0L, 0L))
  }

  @Test fun verifiesRealStatusReportOnly() {
    assertTrue(DeliveryStatus.isVerifiedDelivery(pduPresent = true, isStatusReport = true, format = "3gpp", tpStatus = 0))
    assertTrue(DeliveryStatus.isVerifiedDelivery(pduPresent = true, isStatusReport = true, format = "3gpp2", tpStatus = 0))
    // Missing PDU or non-status-report MUST NEVER be treated as Delivered even if tpStatus == 0
    assertFalse(DeliveryStatus.isVerifiedDelivery(pduPresent = false, isStatusReport = true, format = "3gpp", tpStatus = 0))
    assertFalse(DeliveryStatus.isVerifiedDelivery(pduPresent = true, isStatusReport = false, format = "3gpp", tpStatus = 0))
    assertFalse(DeliveryStatus.isVerifiedDelivery(pduPresent = true, isStatusReport = true, format = "bogus", tpStatus = 0))
    assertFalse(DeliveryStatus.isVerifiedDelivery(pduPresent = true, isStatusReport = true, format = "3gpp", tpStatus = 0x20))
    assertEquals(DeliveryStatus.STATUS_NONE, DeliveryStatus.deliveryStatusFromReport(true, false, "3gpp", 0))
    assertEquals(DeliveryStatus.STATUS_COMPLETE, DeliveryStatus.deliveryStatusFromReport(true, true, "3gpp", 0))
  }

  @Test fun formatsSentErrorReasonsAndDiagJson() {
    assertEquals("No mobile network", DeliveryStatus.sentErrorReason(4, 4))
    assertEquals("Airplane mode or radio off", DeliveryStatus.sentErrorReason(2, 2))
    assertTrue(DeliveryStatus.sentErrorReason(1, 0).contains("SIM balance"))
    assertEquals("Carrier rejected send (error 28)", DeliveryStatus.sentErrorReason(1, 28))
    val json = DeliveryStatus.formatDiagJson(mapOf("messageId" to 7, "rawStatus" to 0, "verified" to true, "reportFormat" to "3gpp", "skip" to null))
    assertEquals("""{"messageId":7,"rawStatus":0,"verified":true,"reportFormat":"3gpp"}""", json)
  }
}

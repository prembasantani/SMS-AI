package com.prem.pawket.sms

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MoneyAlertTest {
  @Test
  fun cardSpend() {
    val h = MoneyAlert.headline("VM-HDFCBK", "Rs.1,800.00 spent on HDFC Bank Card XX5678 at ZOMATO on 02-01-27.")!!
    assertEquals("Debited ₹1,800.00", h.title)
    assertEquals("card ••5678 · to ZOMATO", h.detail)
  }

  @Test
  fun credit() {
    assertEquals("Credited ₹500", MoneyAlert.headline("VM-ICICIB", "Your account XX6417 is credited with Rs 500.")!!.title)
  }

  @Test
  fun payeeCreditIsOurDebit() {
    val h = MoneyAlert.headline("VM-TBSBSMS", "Customer XXXX9999 has been credited with Rs 5.00 in Kotak Bank account from your A/c XX1735.")!!
    assertEquals("Debited ₹5.00", h.title)
  }

  @Test
  fun ignoresPeopleAndDueNotices() {
    assertNull(MoneyAlert.headline("+919876543210", "I sent Rs 500"))
    assertNull(MoneyAlert.headline("VM-SBICRD", "Total amount due Rs 10002 on card XX1002"))
  }
}

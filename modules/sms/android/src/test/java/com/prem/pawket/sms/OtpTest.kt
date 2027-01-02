package com.prem.pawket.sms

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class OtpTest {
  private fun otp(s: String?) = Otp.extract(s)

  @Test fun commonBankAndAppOtps() {
    assertEquals("482913", otp("482913 is your OTP for login to HDFC Bank NetBanking. Do not share it with anyone."))
    assertEquals("739201", otp("Your OTP for transaction of Rs. 2,499.00 at AMAZON on card XX1234 is 739201. Valid for 10 mins."))
    assertEquals("5521", otp("Dear Customer, 5521 is the One Time Password (OTP) to verify your mobile number."))
    assertEquals("123456", otp("G-123456 is your Google verification code."))
    assertEquals("84736251", otp("Use verification code 84736251 to sign in to your account."))
    assertEquals("309812", otp("Your Swiggy login code is 309812. It expires in 5 minutes."))
    assertEquals("661204", otp("OTP:661204 for your Paytm wallet. Never share it."))
  }

  @Test fun amountsAccountsDatesAreNotCodes() {
    assertEquals("448812", otp("OTP 448812 to pay INR 15000 to Flipkart from A/c 5678 on 12-05-2024."))
    assertNull(otp("Rs 15000 debited from A/c XX5678 on 12-05-2024. Not you? Call 18002586161"))
    assertNull(otp("Never share your OTP with anyone. Bank never asks for OTP."))
    assertNull(otp("Your OTP service has been enabled on card ending 4321."))
    assertNull(otp("Get flat 2000 off! Use code SAVE2000 today."))
    assertNull(otp("Your electricity bill of Rs. 1450 is due on 15 Jan 2025."))
  }

  @Test fun noKeywordNoCode() {
    assertNull(otp("Meet at 1930 near gate 4"))
    assertNull(otp(""))
    assertNull(otp(null))
  }

  @Test fun blockListKeys() {
    assertEquals(BlockList.key("+91 98765 43210"), BlockList.key("09876543210"))
    assertEquals(BlockList.key("9876543210"), BlockList.key("+919876543210"))
    assertEquals(BlockList.key("VM-HDFCBK"), BlockList.key("AX-HDFCBK-S"))
    assertEquals("a:AMAZON", BlockList.key("Amazon"))
  }

  @Test fun mmsNotificationFromHeader() {
    // X-Mms-Message-Type: notification-ind, then From: +919876543210/TYPE=PLMN
    val addr = "+919876543210/TYPE=PLMN".toByteArray()
    val pdu = byteArrayOf(0x8C.toByte(), 0x82.toByte(), 0x98.toByte(), 'a'.code.toByte(), 0, 0x89.toByte(), (addr.size + 2).toByte(), 0x80.toByte()) +
      addr + byteArrayOf(0)
    assertEquals(true, MmsWapPushReceiver.isNotificationInd(pdu))
    assertEquals("+919876543210", MmsWapPushReceiver.fromAddress(pdu))
    assertEquals(false, MmsWapPushReceiver.isNotificationInd(byteArrayOf(0x8C.toByte(), 0x86.toByte())))
  }
}

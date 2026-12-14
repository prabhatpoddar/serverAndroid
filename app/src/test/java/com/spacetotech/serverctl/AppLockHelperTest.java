package com.spacetotech.serverctl;

import static org.junit.Assert.*;

import org.junit.Test;

import java.nio.charset.StandardCharsets;

public class AppLockHelperTest {

    @Test
    public void validatesPinFormatStrictly() {
        assertTrue(AppLockHelper.isValidPinFormat("1234"));
        assertTrue(AppLockHelper.isValidPinFormat("000000"));
        assertTrue(AppLockHelper.isValidPinFormat("98765432"));

        assertFalse(AppLockHelper.isValidPinFormat(null));
        assertFalse(AppLockHelper.isValidPinFormat(""));
        assertFalse(AppLockHelper.isValidPinFormat("123"));
        assertFalse(AppLockHelper.isValidPinFormat("123456789"));
        assertFalse(AppLockHelper.isValidPinFormat("12a4"));
        assertFalse(AppLockHelper.isValidPinFormat("12 4"));
    }

    @Test
    public void hashesAndVerifiesPinWithSalt() {
        byte[] saltA = "0123456789abcdef".getBytes(StandardCharsets.UTF_8);
        byte[] saltB = "fedcba9876543210".getBytes(StandardCharsets.UTF_8);

        String hashA = AppLockHelper.hashPin("4829", saltA);
        String hashB = AppLockHelper.hashPin("4829", saltB);

        assertNotEquals(hashA, hashB);
        assertEquals(64, hashA.length());
        assertTrue(AppLockHelper.verifyPinHash("4829", AppLockHelper.bytesToHex(saltA), hashA));
        assertFalse(AppLockHelper.verifyPinHash("4828", AppLockHelper.bytesToHex(saltA), hashA));
        assertFalse(AppLockHelper.verifyPinHash("4829", AppLockHelper.bytesToHex(saltB), hashA));
    }

    @Test
    public void validatesModesAndTimeouts() {
        assertTrue(AppLockHelper.isValidMode(AppLockHelper.MODE_PIN));
        assertTrue(AppLockHelper.isValidMode(AppLockHelper.MODE_FINGERPRINT));
        assertTrue(AppLockHelper.isValidMode(AppLockHelper.MODE_SCREEN_LOCK));
        assertFalse(AppLockHelper.isValidMode("pattern"));
        assertFalse(AppLockHelper.isValidMode(null));

        assertEquals(0, AppLockHelper.normalizeTimeoutSeconds(-5));
        assertEquals(0, AppLockHelper.normalizeTimeoutSeconds(0));
        assertEquals(30, AppLockHelper.normalizeTimeoutSeconds(30));
        assertEquals(60, AppLockHelper.normalizeTimeoutSeconds(60));
        assertEquals(300, AppLockHelper.normalizeTimeoutSeconds(300));
        assertEquals(0, AppLockHelper.normalizeTimeoutSeconds(15));
    }

    @Test
    public void evaluatesResumeLockConditionsAccurately() {
        assertFalse(AppLockHelper.shouldLockOnResume(false, AppLockHelper.MODE_PIN, true, 1000L, 5000L, 0));
        assertFalse(AppLockHelper.shouldLockOnResume(true, AppLockHelper.MODE_PIN, false, 1000L, 5000L, 0));
        assertFalse(AppLockHelper.shouldLockOnResume(true, AppLockHelper.MODE_FINGERPRINT, false, 0L, 5000L, 0));

        // Immediate lock (0s)
        assertTrue(AppLockHelper.shouldLockOnResume(true, AppLockHelper.MODE_FINGERPRINT, false, 1000L, 1001L, 0));
        assertTrue(AppLockHelper.shouldLockOnResume(true, AppLockHelper.MODE_SCREEN_LOCK, false, 1000L, 1000L, 0));

        // Delayed lock (30s)
        assertFalse(AppLockHelper.shouldLockOnResume(true, AppLockHelper.MODE_PIN, true, 10_000L, 39_999L, 30));
        assertTrue(AppLockHelper.shouldLockOnResume(true, AppLockHelper.MODE_PIN, true, 10_000L, 40_000L, 30));
    }
}

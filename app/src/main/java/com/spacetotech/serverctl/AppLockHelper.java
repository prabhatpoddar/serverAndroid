package com.spacetotech.serverctl;

import android.content.Context;
import android.content.SharedPreferences;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;

/**
 * Persists and validates App Lock configuration (PIN hash, biometric, or device screen lock)
 * using private Android SharedPreferences and salted iterated SHA-256 hashing.
 */
public class AppLockHelper {

    public static final String PREFS_NAME = "opsdeck_app_lock_prefs";

    public static final String MODE_PIN = "pin";
    public static final String MODE_FINGERPRINT = "fingerprint";
    public static final String MODE_SCREEN_LOCK = "screen_lock";

    public static final int MIN_PIN_LENGTH = 4;
    public static final int MAX_PIN_LENGTH = 8;
    public static final int MAX_FAILED_ATTEMPTS = 5;
    public static final long LOCKOUT_DURATION_MS = 30_000L;
    private static final int HASH_ITERATIONS = 10_000;

    private static final String KEY_ENABLED = "lock_enabled";
    private static final String KEY_MODE = "lock_mode";
    private static final String KEY_PIN_HASH = "pin_hash";
    private static final String KEY_PIN_SALT = "pin_salt";
    private static final String KEY_PIN_LENGTH = "pin_length";
    private static final String KEY_ALLOW_BIOMETRIC_WITH_PIN = "allow_biometric_with_pin";
    private static final String KEY_TIMEOUT_SECONDS = "lock_timeout_seconds";
    private static final String KEY_FAILED_ATTEMPTS = "failed_attempts";
    private static final String KEY_LOCKOUT_UNTIL_MS = "lockout_until_ms";

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final SharedPreferences prefs;

    public static class PinCheckResult {
        public final boolean success;
        public final int remainingAttempts;
        public final int lockoutRemainingSeconds;
        public final String error;

        public PinCheckResult(boolean success, int remainingAttempts, int lockoutRemainingSeconds, String error) {
            this.success = success;
            this.remainingAttempts = remainingAttempts;
            this.lockoutRemainingSeconds = lockoutRemainingSeconds;
            this.error = error;
        }
    }

    public AppLockHelper(Context context) {
        this.prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public boolean isEnabled() {
        boolean enabled = prefs.getBoolean(KEY_ENABLED, false);
        if (!enabled) {
            return false;
        }
        String mode = getMode();
        if (MODE_PIN.equals(mode) && !hasPin()) {
            return false;
        }
        return true;
    }

    public String getMode() {
        String mode = prefs.getString(KEY_MODE, MODE_PIN);
        return isValidMode(mode) ? mode : MODE_PIN;
    }

    public boolean hasPin() {
        String hash = prefs.getString(KEY_PIN_HASH, "");
        String salt = prefs.getString(KEY_PIN_SALT, "");
        return hash != null && !hash.isEmpty() && salt != null && !salt.isEmpty();
    }

    public int getPinLength() {
        int len = prefs.getInt(KEY_PIN_LENGTH, 4);
        return (len >= MIN_PIN_LENGTH && len <= MAX_PIN_LENGTH) ? len : 4;
    }

    public boolean isAllowBiometricWithPin() {
        return prefs.getBoolean(KEY_ALLOW_BIOMETRIC_WITH_PIN, false);
    }

    public void setAllowBiometricWithPin(boolean allow) {
        prefs.edit().putBoolean(KEY_ALLOW_BIOMETRIC_WITH_PIN, allow).apply();
    }

    public int getTimeoutSeconds() {
        return normalizeTimeoutSeconds(prefs.getInt(KEY_TIMEOUT_SECONDS, 0));
    }

    public void setTimeoutSeconds(int seconds) {
        prefs.edit().putInt(KEY_TIMEOUT_SECONDS, normalizeTimeoutSeconds(seconds)).apply();
    }

    public int getFailedAttempts() {
        return Math.max(0, prefs.getInt(KEY_FAILED_ATTEMPTS, 0));
    }

    public int getLockoutRemainingSeconds(long nowWallMs) {
        long until = prefs.getLong(KEY_LOCKOUT_UNTIL_MS, 0L);
        if (until <= nowWallMs) {
            return 0;
        }
        long remainingMs = Math.min(until - nowWallMs, LOCKOUT_DURATION_MS);
        return (int) Math.ceil(remainingMs / 1000.0);
    }

    public boolean setPin(String pin) {
        if (!isValidPinFormat(pin)) {
            return false;
        }
        byte[] salt = generateSalt();
        String saltHex = bytesToHex(salt);
        String hashHex = hashPin(pin, salt);
        prefs.edit()
                .putString(KEY_PIN_SALT, saltHex)
                .putString(KEY_PIN_HASH, hashHex)
                .putInt(KEY_PIN_LENGTH, pin.length())
                .putInt(KEY_FAILED_ATTEMPTS, 0)
                .putLong(KEY_LOCKOUT_UNTIL_MS, 0L)
                .apply();
        return true;
    }

    public boolean enableWithMode(String mode, int timeoutSeconds) {
        if (!isValidMode(mode)) {
            return false;
        }
        if (MODE_PIN.equals(mode) && !hasPin()) {
            return false;
        }
        prefs.edit()
                .putBoolean(KEY_ENABLED, true)
                .putString(KEY_MODE, mode)
                .putInt(KEY_TIMEOUT_SECONDS, normalizeTimeoutSeconds(timeoutSeconds))
                .apply();
        return true;
    }

    public void disable() {
        prefs.edit()
                .putBoolean(KEY_ENABLED, false)
                .putInt(KEY_FAILED_ATTEMPTS, 0)
                .putLong(KEY_LOCKOUT_UNTIL_MS, 0L)
                .apply();
    }

    public void resetFailedAttempts() {
        prefs.edit()
                .putInt(KEY_FAILED_ATTEMPTS, 0)
                .putLong(KEY_LOCKOUT_UNTIL_MS, 0L)
                .apply();
    }

    public PinCheckResult checkPin(String candidatePin, long nowWallMs) {
        int lockoutSec = getLockoutRemainingSeconds(nowWallMs);
        if (lockoutSec > 0) {
            return new PinCheckResult(
                    false,
                    0,
                    lockoutSec,
                    "Too many attempts. Try again in " + lockoutSec + "s"
            );
        }

        if (!hasPin()) {
            return new PinCheckResult(false, MAX_FAILED_ATTEMPTS, 0, "No PIN configured");
        }

        String saltHex = prefs.getString(KEY_PIN_SALT, "");
        String expectedHashHex = prefs.getString(KEY_PIN_HASH, "");
        if (isValidPinFormat(candidatePin) && verifyPinHash(candidatePin, saltHex, expectedHashHex)) {
            resetFailedAttempts();
            return new PinCheckResult(true, MAX_FAILED_ATTEMPTS, 0, "");
        }

        int failed = getFailedAttempts() + 1;
        if (failed >= MAX_FAILED_ATTEMPTS) {
            long until = nowWallMs + LOCKOUT_DURATION_MS;
            prefs.edit()
                    .putInt(KEY_FAILED_ATTEMPTS, 0)
                    .putLong(KEY_LOCKOUT_UNTIL_MS, until)
                    .apply();
            int waitSec = (int) (LOCKOUT_DURATION_MS / 1000L);
            return new PinCheckResult(
                    false,
                    0,
                    waitSec,
                    "Too many attempts. Try again in " + waitSec + "s"
            );
        }

        prefs.edit().putInt(KEY_FAILED_ATTEMPTS, failed).apply();
        int remaining = MAX_FAILED_ATTEMPTS - failed;
        return new PinCheckResult(
                false,
                remaining,
                0,
                "Incorrect PIN (" + remaining + (remaining == 1 ? " attempt left)" : " attempts left)")
        );
    }

    public boolean shouldLockOnForeground(long lastBackgroundElapsedMs, long nowElapsedMs) {
        return shouldLockOnResume(
                isEnabled(),
                getMode(),
                hasPin(),
                lastBackgroundElapsedMs,
                nowElapsedMs,
                getTimeoutSeconds()
        );
    }

    // ------------------------------------------------------------------------
    // Pure static helpers (unit-testable without Android Context)
    // ------------------------------------------------------------------------

    public static boolean isValidMode(String mode) {
        return MODE_PIN.equals(mode)
                || MODE_FINGERPRINT.equals(mode)
                || MODE_SCREEN_LOCK.equals(mode);
    }

    public static boolean isValidPinFormat(String pin) {
        if (pin == null) {
            return false;
        }
        int len = pin.length();
        if (len < MIN_PIN_LENGTH || len > MAX_PIN_LENGTH) {
            return false;
        }
        for (int i = 0; i < len; i++) {
            char c = pin.charAt(i);
            if (c < '0' || c > '9') {
                return false;
            }
        }
        return true;
    }

    public static int normalizeTimeoutSeconds(int seconds) {
        if (seconds <= 0) {
            return 0;
        }
        if (seconds == 30 || seconds == 60 || seconds == 300) {
            return seconds;
        }
        return 0;
    }

    public static boolean shouldLockOnResume(
            boolean enabled,
            String mode,
            boolean hasPinHash,
            long lastBackgroundElapsedMs,
            long nowElapsedMs,
            int timeoutSeconds
    ) {
        if (!enabled || !isValidMode(mode)) {
            return false;
        }
        if (MODE_PIN.equals(mode) && !hasPinHash) {
            return false;
        }
        if (lastBackgroundElapsedMs <= 0L || nowElapsedMs < lastBackgroundElapsedMs) {
            return false;
        }
        long thresholdMs = Math.max(0, normalizeTimeoutSeconds(timeoutSeconds)) * 1000L;
        return (nowElapsedMs - lastBackgroundElapsedMs) >= thresholdMs;
    }

    public static byte[] generateSalt() {
        byte[] salt = new byte[16];
        SECURE_RANDOM.nextBytes(salt);
        return salt;
    }

    public static String hashPin(String pin, byte[] salt) {
        if (pin == null || salt == null || salt.length == 0) {
            throw new IllegalArgumentException("PIN and non-empty salt are required");
        }
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            md.update(salt);
            md.update(pin.getBytes(StandardCharsets.UTF_8));
            byte[] digest = md.digest();
            for (int i = 1; i < HASH_ITERATIONS; i++) {
                md.reset();
                md.update(digest);
                md.update(salt);
                digest = md.digest();
            }
            return bytesToHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    public static boolean verifyPinHash(String candidatePin, String saltHex, String expectedHashHex) {
        if (candidatePin == null || saltHex == null || expectedHashHex == null) {
            return false;
        }
        byte[] salt = hexToBytes(saltHex);
        byte[] expected = hexToBytes(expectedHashHex);
        if (salt == null || expected == null || salt.length == 0 || expected.length == 0) {
            return false;
        }
        byte[] actual = hexToBytes(hashPin(candidatePin, salt));
        return actual != null && MessageDigest.isEqual(actual, expected);
    }

    public static String bytesToHex(byte[] bytes) {
        if (bytes == null) {
            return "";
        }
        char[] hexChars = new char[bytes.length * 2];
        final char[] alphabet = "0123456789abcdef".toCharArray();
        for (int i = 0; i < bytes.length; i++) {
            int v = bytes[i] & 0xFF;
            hexChars[i * 2] = alphabet[v >>> 4];
            hexChars[i * 2 + 1] = alphabet[v & 0x0F];
        }
        return new String(hexChars);
    }

    public static byte[] hexToBytes(String hex) {
        if (hex == null || hex.isEmpty() || (hex.length() % 2) != 0) {
            return null;
        }
        int len = hex.length();
        byte[] out = new byte[len / 2];
        for (int i = 0; i < len; i += 2) {
            int hi = Character.digit(hex.charAt(i), 16);
            int lo = Character.digit(hex.charAt(i + 1), 16);
            if (hi < 0 || lo < 0) {
                return null;
            }
            out[i / 2] = (byte) ((hi << 4) | lo);
        }
        return out;
    }
}

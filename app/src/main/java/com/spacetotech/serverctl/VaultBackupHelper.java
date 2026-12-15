package com.spacetotech.serverctl;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;

import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Decodes and normalizes ServerCTL Mac backups (.vault / .serverctl-backup) and JSON server lists.
 * Matches BackupCrypto in the macOS ServerCTL app (STTVAULT2 + HKDF-SHA256 + AES-256-GCM).
 */
public final class VaultBackupHelper {

    static final byte[] MAGIC_HEADER = "STTVAULT2".getBytes(StandardCharsets.UTF_8);
    static final int SALT_LENGTH = 16;
    static final int NONCE_LENGTH = 12;
    static final int GCM_TAG_LENGTH_BYTES = 16;
    static final int GCM_TAG_BITS = 128;
    private static final byte[] DEFAULT_SECRET =
            "serverctl_opsdeck_secure_vault_v2_bundle".getBytes(StandardCharsets.UTF_8);

    private VaultBackupHelper() {
    }

    public static class VaultException extends Exception {
        private final String errorCode;

        public VaultException(String errorCode, String message) {
            super(message);
            this.errorCode = errorCode;
        }

        public VaultException(String errorCode, String message, Throwable cause) {
            super(message, cause);
            this.errorCode = errorCode;
        }

        public String getErrorCode() {
            return errorCode;
        }
    }

    /**
     * Returns true when raw bytes begin with the STTVAULT2 magic header.
     */
    public static boolean isVaultFormat(byte[] data) {
        if (data == null || data.length < MAGIC_HEADER.length) {
            return false;
        }
        for (int i = 0; i < MAGIC_HEADER.length; i++) {
            if (data[i] != MAGIC_HEADER[i]) {
                return false;
            }
        }
        return true;
    }

    /**
     * RFC 5869 HKDF-SHA256 key derivation matching Apple CryptoKit HKDF&lt;SHA256&gt;.deriveKey.
     */
    public static byte[] deriveKeyHkdfSha256(byte[] inputKeyMaterial, byte[] salt, byte[] info, int outputLength)
            throws GeneralSecurityException {
        byte[] effectiveSalt = (salt != null && salt.length > 0) ? salt : new byte[32];
        byte[] effectiveInfo = (info != null) ? info : new byte[0];

        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(effectiveSalt, "HmacSHA256"));
        byte[] prk = mac.doFinal(inputKeyMaterial);

        byte[] result = new byte[outputLength];
        byte[] previousBlock = new byte[0];
        int offset = 0;
        int counter = 1;

        while (offset < outputLength) {
            mac.init(new SecretKeySpec(prk, "HmacSHA256"));
            mac.update(previousBlock);
            mac.update(effectiveInfo);
            mac.update((byte) counter);
            previousBlock = mac.doFinal();

            int copyLen = Math.min(previousBlock.length, outputLength - offset);
            System.arraycopy(previousBlock, 0, result, offset, copyLen);
            offset += copyLen;
            counter++;
        }
        return result;
    }

    /**
     * Decrypts an STTVAULT2 vault payload using the provided password or the built-in default secret.
     */
    public static byte[] decryptVaultBytes(byte[] data, String password) throws VaultException {
        int minLength = MAGIC_HEADER.length + SALT_LENGTH + NONCE_LENGTH + GCM_TAG_LENGTH_BYTES + 1;
        if (data == null || data.length < minLength) {
            throw new VaultException("PAYLOAD_TOO_SHORT", "Backup file is incomplete or truncated.");
        }
        if (!isVaultFormat(data)) {
            throw new VaultException("INVALID_HEADER", "Invalid vault header (expected STTVAULT2).");
        }

        int saltStart = MAGIC_HEADER.length;
        int saltEnd = saltStart + SALT_LENGTH;
        int nonceEnd = saltEnd + NONCE_LENGTH;

        byte[] salt = Arrays.copyOfRange(data, saltStart, saltEnd);
        byte[] nonce = Arrays.copyOfRange(data, saltEnd, nonceEnd);
        byte[] cipherTextWithTag = Arrays.copyOfRange(data, nonceEnd, data.length);

        String trimmedPassword = password != null ? password.trim() : "";
        boolean hasPassword = !trimmedPassword.isEmpty();
        byte[] ikm = hasPassword ? trimmedPassword.getBytes(StandardCharsets.UTF_8) : DEFAULT_SECRET;

        try {
            byte[] keyBytes = deriveKeyHkdfSha256(ikm, salt, new byte[0], 32);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(
                    Cipher.DECRYPT_MODE,
                    new SecretKeySpec(keyBytes, "AES"),
                    new GCMParameterSpec(GCM_TAG_BITS, nonce)
            );
            return cipher.doFinal(cipherTextWithTag);
        } catch (AEADBadTagException e) {
            if (!hasPassword) {
                throw new VaultException(
                        "PASSWORD_REQUIRED",
                        "This backup vault is password-protected. Please enter your backup password.",
                        e
                );
            }
            throw new VaultException(
                    "WRONG_PASSWORD",
                    "Decryption failed. Incorrect password or modified vault file.",
                    e
            );
        } catch (GeneralSecurityException e) {
            throw new VaultException(
                    hasPassword ? "WRONG_PASSWORD" : "DECRYPTION_FAILED",
                    "Unable to decrypt backup vault: " + e.getMessage(),
                    e
            );
        }
    }

    /**
     * Parses a .vault, .serverctl-backup, or .json backup into a normalized JSON response string
     * ready for the WebView UI.
     */
    public static String parseBackupToJson(byte[] rawBytes, String password) {
        if (rawBytes == null || rawBytes.length == 0) {
            return errorResponse("EMPTY_FILE", "The selected backup file is empty.");
        }

        try {
            if (isVaultFormat(rawBytes)) {
                byte[] decrypted = decryptVaultBytes(rawBytes, password);
                String jsonText = decodeUtf8StrippingBom(decrypted).trim();
                JSONObject payload = new JSONObject(jsonText);
                return buildSuccessResponse("vault", payload, null);
            }

            String text = decodeUtf8StrippingBom(rawBytes).trim();
            if (text.startsWith("[")) {
                JSONArray array = new JSONArray(text);
                return buildSuccessResponse("json_array", null, array);
            }
            if (text.startsWith("{")) {
                JSONObject obj = new JSONObject(text);
                if (obj.has("servers") && obj.opt("servers") instanceof JSONArray) {
                    return buildSuccessResponse("json_payload", obj, null);
                }
                if (obj.has("host") && (obj.has("username") || obj.has("user"))) {
                    JSONArray single = new JSONArray();
                    single.put(obj);
                    return buildSuccessResponse("json_array", null, single);
                }
            }

            return errorResponse(
                    "UNSUPPORTED_FORMAT",
                    "Unsupported file format. Please select a ServerCTL .vault, .serverctl-backup, or .json file."
            );
        } catch (VaultException ve) {
            return errorResponse(ve.getErrorCode(), ve.getMessage());
        } catch (Exception e) {
            String detail = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
            return errorResponse("PARSE_ERROR", "Failed to read backup contents: " + detail);
        }
    }

    private static String buildSuccessResponse(String format, JSONObject payload, JSONArray flatServers)
            throws Exception {
        JSONArray normalizedServers = new JSONArray();
        JSONObject summary = new JSONObject();

        if (payload != null) {
            Map<String, String> pemContentByName = new HashMap<>();
            Map<String, String> pemContentByPath = new HashMap<>();
            JSONArray pemFiles = payload.optJSONArray("pemFiles");
            if (pemFiles != null) {
                for (int i = 0; i < pemFiles.length(); i++) {
                    JSONObject pem = pemFiles.optJSONObject(i);
                    if (pem == null) continue;
                    String content = pem.optString("content", "");
                    if (content.isEmpty()) continue;
                    String fname = pem.optString("filename", "");
                    String origPath = pem.optString("originalPath", "");
                    if (!fname.isEmpty()) pemContentByName.put(fname, content);
                    if (!origPath.isEmpty()) pemContentByPath.put(origPath, content);
                }
            }

            Map<String, String> keychainMap = new HashMap<>();
            JSONObject keychainObj = payload.optJSONObject("keychainItems");
            if (keychainObj != null) {
                Iterator<String> keys = keychainObj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    String val = keychainObj.optString(k, "");
                    if (!val.isEmpty()) {
                        keychainMap.put(k, val);
                    }
                }
            }

            JSONArray rawServers = payload.optJSONArray("servers");
            if (rawServers != null) {
                for (int i = 0; i < rawServers.length(); i++) {
                    JSONObject entry = rawServers.optJSONObject(i);
                    if (entry == null) continue;
                    JSONObject normalized = normalizeBackupServerEntry(entry, pemContentByName, pemContentByPath, keychainMap);
                    if (normalized != null) {
                        normalizedServers.put(normalized);
                    }
                }
            }

            summary.put("deviceName", payload.optString("deviceName", "Mac"));
            summary.put("appVersion", payload.optString("appVersion", ""));
            summary.put("createdAt", payload.optString("createdAt", ""));
            summary.put("isPasswordProtected", payload.optBoolean("isPasswordProtected", false));
            summary.put("pemKeyCount", pemFiles != null ? pemFiles.length() : 0);
            JSONArray gitTokens = payload.optJSONArray("gitTokens");
            summary.put("gitTokenCount", gitTokens != null ? gitTokens.length() : 0);
            JSONArray tunnels = payload.optJSONArray("tunnels");
            summary.put("tunnelCount", tunnels != null ? tunnels.length() : 0);
        } else if (flatServers != null) {
            for (int i = 0; i < flatServers.length(); i++) {
                JSONObject entry = flatServers.optJSONObject(i);
                if (entry == null) continue;
                JSONObject normalized = normalizeFlatServerEntry(entry);
                if (normalized != null) {
                    normalizedServers.put(normalized);
                }
            }
            summary.put("deviceName", "JSON Export");
            summary.put("appVersion", "");
            summary.put("createdAt", "");
            summary.put("isPasswordProtected", false);
            summary.put("pemKeyCount", 0);
            summary.put("gitTokenCount", 0);
            summary.put("tunnelCount", 0);
        }

        summary.put("serverCount", normalizedServers.length());

        JSONObject result = new JSONObject();
        result.put("success", true);
        result.put("format", format);
        result.put("summary", summary);
        result.put("servers", normalizedServers);
        return result.toString();
    }

    private static JSONObject normalizeBackupServerEntry(
            JSONObject entry,
            Map<String, String> pemContentByName,
            Map<String, String> pemContentByPath,
            Map<String, String> keychainMap
    ) throws Exception {
        JSONObject serverObj = entry.optJSONObject("server");
        if (serverObj == null) {
            return normalizeFlatServerEntry(entry);
        }

        String host = serverObj.optString("host", "").trim();
        String user = serverObj.optString("username", serverObj.optString("user", "")).trim();
        if (host.isEmpty() || user.isEmpty()) {
            return null;
        }

        String portStr = readPortString(serverObj.opt("port"));
        int port = parsePortInt(portStr);
        String name = serverObj.optString("name", "").trim();
        if (name.isEmpty()) name = host;

        String rawAuth = serverObj.optString("authMethod", serverObj.optString("authType", "password"));
        boolean isKeyAuth = "pemKey".equalsIgnoreCase(rawAuth) || "key".equalsIgnoreCase(rawAuth);
        String authType = isKeyAuth ? "key" : "password";

        String color = serverObj.optString("color", "slate").trim().toLowerCase(Locale.ROOT);
        if (color.isEmpty()) color = "slate";
        boolean useSudo = serverObj.optBoolean("useSudo", false);

        String accountId = user + "@" + host + ":" + portStr;
        String sshPass = nonEmptyOrFallback(entry.optString("sshPassword", ""), keychainMap.get(accountId));
        String sudoPass = nonEmptyOrFallback(entry.optString("sudoPassword", ""), keychainMap.get("sudo:" + accountId));

        String keyPath = serverObj.optString("keyPath", "").trim();
        String pemFileName = entry.optString("pemKeyFilename", "").trim();
        if (pemFileName.isEmpty() && !keyPath.isEmpty()) {
            pemFileName = extractFileName(keyPath);
        }

        String pemContent = entry.optString("pemKeyContent", "");
        if (pemContent.isEmpty() && !keyPath.isEmpty()) {
            String byPath = pemContentByPath.get(keyPath);
            if (byPath != null) pemContent = byPath;
        }
        if (pemContent.isEmpty() && !pemFileName.isEmpty()) {
            String byName = pemContentByName.get(pemFileName);
            if (byName != null) pemContent = byName;
        }

        JSONObject normalized = new JSONObject();
        normalized.put("name", name);
        normalized.put("host", host);
        normalized.put("port", port);
        normalized.put("user", user);
        normalized.put("color", color);
        normalized.put("authType", authType);
        normalized.put("useSudo", useSudo);
        normalized.put("sudoPassword", sudoPass);

        if (isKeyAuth) {
            normalized.put("password", "");
            normalized.put("keyPassphrase", sshPass);
            normalized.put("keyText", pemContent);
            normalized.put("keyFileName", pemFileName);
        } else {
            normalized.put("password", sshPass);
            normalized.put("keyPassphrase", "");
            normalized.put("keyText", "");
            normalized.put("keyFileName", "");
        }
        return normalized;
    }

    private static JSONObject normalizeFlatServerEntry(JSONObject item) throws Exception {
        String host = item.optString("host", "").trim();
        String user = item.optString("username", item.optString("user", "")).trim();
        if (host.isEmpty() || user.isEmpty()) {
            return null;
        }

        int port = parsePortInt(readPortString(item.opt("port")));
        String name = item.optString("name", "").trim();
        if (name.isEmpty()) name = host;

        String rawAuth = item.optString("authMethod", item.optString("authType", "password"));
        boolean isKeyAuth = "pemKey".equalsIgnoreCase(rawAuth) || "key".equalsIgnoreCase(rawAuth);
        String color = item.optString("color", "slate").trim().toLowerCase(Locale.ROOT);
        if (color.isEmpty()) color = "slate";

        JSONObject normalized = new JSONObject();
        normalized.put("name", name);
        normalized.put("host", host);
        normalized.put("port", port);
        normalized.put("user", user);
        normalized.put("color", color);
        normalized.put("authType", isKeyAuth ? "key" : "password");
        normalized.put("password", item.optString("password", ""));
        normalized.put("keyPassphrase", item.optString("keyPassphrase", ""));
        normalized.put("keyText", item.optString("keyText", ""));
        normalized.put("keyFileName", item.optString("keyFileName", ""));
        normalized.put("useSudo", item.optBoolean("useSudo", false));
        normalized.put("sudoPassword", item.optString("sudoPassword", ""));
        return normalized;
    }

    private static String readPortString(Object portObj) {
        if (portObj == null || portObj == JSONObject.NULL) {
            return "22";
        }
        String raw = String.valueOf(portObj).trim();
        return raw.isEmpty() ? "22" : raw;
    }

    private static int parsePortInt(String portStr) {
        try {
            int p = Integer.parseInt(portStr.trim());
            return (p > 0 && p <= 65535) ? p : 22;
        } catch (NumberFormatException e) {
            return 22;
        }
    }

    private static String nonEmptyOrFallback(String primary, String fallback) {
        if (primary != null && !primary.isEmpty()) {
            return primary;
        }
        return fallback != null ? fallback : "";
    }

    private static String extractFileName(String path) {
        if (path == null || path.isEmpty()) return "";
        int slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
        return slash >= 0 ? path.substring(slash + 1) : path;
    }

    private static String decodeUtf8StrippingBom(byte[] bytes) {
        if (bytes.length >= 3
                && (bytes[0] & 0xFF) == 0xEF
                && (bytes[1] & 0xFF) == 0xBB
                && (bytes[2] & 0xFF) == 0xBF) {
            return new String(bytes, 3, bytes.length - 3, StandardCharsets.UTF_8);
        }
        return new String(bytes, StandardCharsets.UTF_8);
    }

    private static String errorResponse(String errorCode, String message) {
        JSONObject res = new JSONObject();
        try {
            res.put("success", false);
            res.put("errorCode", errorCode);
            res.put("error", message);
        } catch (Exception ignored) {
        }
        return res.toString();
    }
}

package com.spacetotech.serverctl;

import static org.junit.Assert.*;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

public class VaultBackupHelperTest {

    private static final byte[] DEFAULT_SECRET =
            "serverctl_opsdeck_secure_vault_v2_bundle".getBytes(StandardCharsets.UTF_8);

    private static byte[] sealTestVault(String jsonPayload, String password) throws Exception {
        SecureRandom rng = new SecureRandom();
        byte[] salt = new byte[16];
        byte[] nonce = new byte[12];
        rng.nextBytes(salt);
        rng.nextBytes(nonce);

        byte[] ikm = (password != null && !password.trim().isEmpty())
                ? password.trim().getBytes(StandardCharsets.UTF_8)
                : DEFAULT_SECRET;
        byte[] keyBytes = VaultBackupHelper.deriveKeyHkdfSha256(ikm, salt, new byte[0], 32);

        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(keyBytes, "AES"), new GCMParameterSpec(128, nonce));
        byte[] cipherAndTag = cipher.doFinal(jsonPayload.getBytes(StandardCharsets.UTF_8));

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(VaultBackupHelper.MAGIC_HEADER);
        out.write(salt);
        out.write(nonce);
        out.write(cipherAndTag);
        return out.toByteArray();
    }

    private static String sampleMacBackupJson(boolean passwordProtected) throws Exception {
        JSONObject pwdServer = new JSONObject()
                .put("name", "Prod API")
                .put("host", "10.0.0.10")
                .put("port", "22")
                .put("username", "ubuntu")
                .put("authMethod", "password")
                .put("useSudo", true)
                .put("color", "red");

        JSONObject pwdEntry = new JSONObject()
                .put("server", pwdServer)
                .put("sshPassword", "pass-123")
                .put("sudoPassword", "sudo-456");

        JSONObject keyServer = new JSONObject()
                .put("name", "Staging")
                .put("host", "staging.example.com")
                .put("port", "2222")
                .put("username", "deploy")
                .put("authMethod", "pemKey")
                .put("keyPath", "/Users/me/.ssh/staging.pem")
                .put("useSudo", false)
                .put("color", "orange");

        JSONObject keyEntry = new JSONObject()
                .put("server", keyServer)
                .put("sshPassword", "key-passphrase");

        JSONArray pemFiles = new JSONArray().put(
                new JSONObject()
                        .put("filename", "staging.pem")
                        .put("originalPath", "/Users/me/.ssh/staging.pem")
                        .put("content", "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----")
        );

        return new JSONObject()
                .put("version", 2)
                .put("createdAt", "2026-12-14T10:00:00Z")
                .put("appVersion", "1.2.0")
                .put("deviceName", "Prabhat's MacBook")
                .put("isPasswordProtected", passwordProtected)
                .put("servers", new JSONArray().put(pwdEntry).put(keyEntry))
                .put("pemFiles", pemFiles)
                .put("keychainItems", new JSONObject())
                .toString();
    }

    @Test
    public void decryptsDefaultSecretVaultAndNormalizesServers() throws Exception {
        byte[] vaultBytes = sealTestVault(sampleMacBackupJson(false), null);
        assertTrue(VaultBackupHelper.isVaultFormat(vaultBytes));

        JSONObject res = new JSONObject(VaultBackupHelper.parseBackupToJson(vaultBytes, ""));
        assertTrue(res.getBoolean("success"));
        assertEquals("vault", res.getString("format"));

        JSONObject summary = res.getJSONObject("summary");
        assertEquals(2, summary.getInt("serverCount"));
        assertEquals(1, summary.getInt("pemKeyCount"));
        assertEquals("Prabhat's MacBook", summary.getString("deviceName"));

        JSONArray servers = res.getJSONArray("servers");
        assertEquals(2, servers.length());

        JSONObject s0 = servers.getJSONObject(0);
        assertEquals("Prod API", s0.getString("name"));
        assertEquals("10.0.0.10", s0.getString("host"));
        assertEquals(22, s0.getInt("port"));
        assertEquals("ubuntu", s0.getString("user"));
        assertEquals("password", s0.getString("authType"));
        assertEquals("pass-123", s0.getString("password"));
        assertEquals("sudo-456", s0.getString("sudoPassword"));
        assertTrue(s0.getBoolean("useSudo"));
        assertEquals("red", s0.getString("color"));

        JSONObject s1 = servers.getJSONObject(1);
        assertEquals("Staging", s1.getString("name"));
        assertEquals(2222, s1.getInt("port"));
        assertEquals("key", s1.getString("authType"));
        assertEquals("", s1.getString("password"));
        assertEquals("key-passphrase", s1.getString("keyPassphrase"));
        assertEquals("staging.pem", s1.getString("keyFileName"));
        assertTrue(s1.getString("keyText").contains("BEGIN OPENSSH PRIVATE KEY"));
    }

    @Test
    public void passwordProtectedVaultHandlesMissingWrongAndCorrectPassword() throws Exception {
        byte[] vaultBytes = sealTestVault(sampleMacBackupJson(true), "MyVaultSecret!99");

        JSONObject missing = new JSONObject(VaultBackupHelper.parseBackupToJson(vaultBytes, null));
        assertFalse(missing.getBoolean("success"));
        assertEquals("PASSWORD_REQUIRED", missing.getString("errorCode"));

        JSONObject wrong = new JSONObject(VaultBackupHelper.parseBackupToJson(vaultBytes, "wrong-password"));
        assertFalse(wrong.getBoolean("success"));
        assertEquals("WRONG_PASSWORD", wrong.getString("errorCode"));

        JSONObject ok = new JSONObject(VaultBackupHelper.parseBackupToJson(vaultBytes, "  MyVaultSecret!99 \n"));
        assertTrue(ok.getBoolean("success"));
        assertEquals(2, ok.getJSONArray("servers").length());
    }

    @Test
    public void supportsPlainJsonArrayWithUtf8Bom() throws Exception {
        String json = "\uFEFF" + new JSONArray()
                .put(new JSONObject()
                        .put("name", "Web1")
                        .put("host", "1.2.3.4")
                        .put("port", 2200)
                        .put("username", "root")
                        .put("authMethod", "password")
                        .put("color", "cyan"))
                .toString();

        JSONObject res = new JSONObject(
                VaultBackupHelper.parseBackupToJson(json.getBytes(StandardCharsets.UTF_8), "")
        );
        assertTrue(res.getBoolean("success"));
        assertEquals("json_array", res.getString("format"));
        JSONObject srv = res.getJSONArray("servers").getJSONObject(0);
        assertEquals("Web1", srv.getString("name"));
        assertEquals(2200, srv.getInt("port"));
        assertEquals("root", srv.getString("user"));
        assertEquals("cyan", srv.getString("color"));
    }

    @Test
    public void rejectsEmptyTruncatedAndUnsupportedFiles() throws Exception {
        JSONObject empty = new JSONObject(VaultBackupHelper.parseBackupToJson(new byte[0], ""));
        assertFalse(empty.getBoolean("success"));
        assertEquals("EMPTY_FILE", empty.getString("errorCode"));

        byte[] truncated = "STTVAULT2short".getBytes(StandardCharsets.UTF_8);
        JSONObject tooShort = new JSONObject(VaultBackupHelper.parseBackupToJson(truncated, ""));
        assertFalse(tooShort.getBoolean("success"));
        assertEquals("PAYLOAD_TOO_SHORT", tooShort.getString("errorCode"));

        byte[] randomText = "hello world not a backup".getBytes(StandardCharsets.UTF_8);
        JSONObject unsupported = new JSONObject(VaultBackupHelper.parseBackupToJson(randomText, ""));
        assertFalse(unsupported.getBoolean("success"));
        assertEquals("UNSUPPORTED_FORMAT", unsupported.getString("errorCode"));
    }
}

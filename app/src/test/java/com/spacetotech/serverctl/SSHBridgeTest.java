package com.spacetotech.serverctl;

import static org.junit.Assert.*;

import org.apache.sshd.common.config.keys.KeyUtils;
import org.apache.sshd.server.SshServer;
import org.apache.sshd.server.config.keys.AuthorizedKeysAuthenticator;
import org.apache.sshd.server.auth.keyboard.InteractiveChallenge;
import org.apache.sshd.server.auth.keyboard.KeyboardInteractiveAuthenticator;
import org.apache.sshd.server.command.Command;
import org.apache.sshd.server.keyprovider.SimpleGeneratorHostKeyProvider;
import org.apache.sshd.server.session.ServerSession;
import org.json.JSONObject;
import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PublicKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.Base64;
import java.util.List;

public class SSHBridgeTest {

    @Test
    public void validationRejectsMissingFields() throws Exception {
        MainActivity.SSHBridge bridge = new MainActivity.SSHBridge();

        JSONObject noHost = new JSONObject(bridge.connect("  ", 22, "root", "password", "secret", ""));
        assertFalse(noHost.getBoolean("success"));
        assertTrue(noHost.getString("error").contains("Host is required"));

        JSONObject noUser = new JSONObject(bridge.connect("127.0.0.1", 22, "", "password", "secret", ""));
        assertFalse(noUser.getBoolean("success"));
        assertTrue(noUser.getString("error").contains("Username is required"));

        JSONObject noKey = new JSONObject(bridge.connect("127.0.0.1", 22, "root", "key", "", "   "));
        assertFalse(noKey.getBoolean("success"));
        assertTrue(noKey.getString("error").contains("Private key"));
    }

    @Test
    public void refusesOperationsWhileAppIsLocked() throws Exception {
        MainActivity.SSHBridge lockedBridge = new MainActivity.SSHBridge(null, () -> true);

        JSONObject connectRes = new JSONObject(lockedBridge.connect("127.0.0.1", 22, "root", "password", "secret", ""));
        assertFalse(connectRes.getBoolean("success"));
        assertEquals("App is locked", connectRes.getString("error"));

        JSONObject execRes = new JSONObject(lockedBridge.execCommand("uname -a"));
        assertFalse(execRes.getBoolean("success"));
        assertEquals("App is locked", execRes.getString("error"));
        assertEquals(1, execRes.getInt("exitCode"));
    }

    @Test
    public void normalizePrivateKeyNormalizesLineEndings() {
        String raw = "\r\n  -----BEGIN OPENSSH PRIVATE KEY-----\r\nabc\r\n-----END OPENSSH PRIVATE KEY-----  \r\n";
        String normalized = MainActivity.SSHBridge.normalizePrivateKey(raw);
        assertFalse(normalized.contains("\r"));
        assertTrue(normalized.startsWith("-----BEGIN OPENSSH PRIVATE KEY-----\n"));
        assertTrue(normalized.endsWith("-----END OPENSSH PRIVATE KEY-----\n"));
    }

    @Test
    public void realPasswordKeyboardInteractiveAndKeyAuthWork() throws Exception {
        Path hostKeyFile = Files.createTempFile("sshd-hostkey", ".ser");
        Files.deleteIfExists(hostKeyFile);

        // Generate real OpenSSH Ed25519 private keys via ssh-keygen (both unencrypted and passphrase-protected)
        Path tmpDir = Files.createTempDirectory("ssh-test-keys");
        Path edKeyPath = tmpDir.resolve("id_ed25519");
        Path edEncKeyPath = tmpDir.resolve("id_ed25519_enc");
        runProcess("ssh-keygen", "-t", "ed25519", "-N", "", "-f", edKeyPath.toString());
        runProcess("ssh-keygen", "-t", "ed25519", "-N", "keyPassphrase!42", "-f", edEncKeyPath.toString());

        String edPrivateKeyPem = new String(Files.readAllBytes(edKeyPath), StandardCharsets.UTF_8);
        String edEncPrivateKeyPem = new String(Files.readAllBytes(edEncKeyPath), StandardCharsets.UTF_8);
        String edPubLine = new String(Files.readAllBytes(tmpDir.resolve("id_ed25519.pub")), StandardCharsets.UTF_8).trim();
        String edEncPubLine = new String(Files.readAllBytes(tmpDir.resolve("id_ed25519_enc.pub")), StandardCharsets.UTF_8).trim();

        Path authKeysPath = tmpDir.resolve("authorized_keys");
        Files.write(authKeysPath, (edPubLine + "\n" + edEncPubLine + "\n").getBytes(StandardCharsets.UTF_8));
        AuthorizedKeysAuthenticator authKeys = new AuthorizedKeysAuthenticator(authKeysPath);

        // Also generate an RSA 2048 keypair in PKCS#8 PEM format (tests rsa-sha2-256 / rsa-sha2-512)
        KeyPairGenerator rsaGen = KeyPairGenerator.getInstance("RSA");
        rsaGen.initialize(2048);
        KeyPair rsaKeyPair = rsaGen.generateKeyPair();
        String rsaPrivateKeyPem = "-----BEGIN PRIVATE KEY-----\n"
                + Base64.getMimeEncoder(64, new byte[]{'\n'}).encodeToString(new PKCS8EncodedKeySpec(rsaKeyPair.getPrivate().getEncoded()).getEncoded())
                + "\n-----END PRIVATE KEY-----\n";

        SshServer sshd = SshServer.setUpDefaultServer();
        sshd.setHost("127.0.0.1");
        sshd.setPort(0);
        sshd.setKeyPairProvider(new SimpleGeneratorHostKeyProvider(hostKeyFile));

        // Password auth
        sshd.setPasswordAuthenticator((username, password, session) ->
                "testuser".equals(username) && "realS3cr3t!".equals(password));

        // Keyboard-interactive auth (for kbdUser only, simulating KbdInteractiveAuthentication yes / PasswordAuthentication no)
        sshd.setKeyboardInteractiveAuthenticator(new KeyboardInteractiveAuthenticator() {
            @Override
            public InteractiveChallenge generateChallenge(ServerSession session, String username, String lang, String submethods) {
                InteractiveChallenge challenge = new InteractiveChallenge();
                challenge.setInteractionName("PAM");
                challenge.addPrompt("Password: ", false);
                return challenge;
            }

            @Override
            public boolean authenticate(ServerSession session, String username, List<String> responses) {
                return "kbduser".equals(username)
                        && responses != null
                        && responses.size() == 1
                        && "kbdS3cr3t!".equals(responses.get(0));
            }
        });

        // Public key auth accepting both Ed25519 keys (via authorized_keys) and RSA key
        sshd.setPublickeyAuthenticator((username, key, session) -> {
            if (!"keyuser".equals(username)) return false;
            return authKeys.authenticate(username, key, session)
                    || KeyUtils.compareKeys(key, rsaKeyPair.getPublic());
        });

        // Simple exec command handler
        sshd.setCommandFactory((channel, command) -> new Command() {
            private OutputStream out;
            private OutputStream err;
            private org.apache.sshd.server.ExitCallback callback;

            @Override public void setInputStream(InputStream in) {}
            @Override public void setOutputStream(OutputStream out) { this.out = out; }
            @Override public void setErrorStream(OutputStream err) { this.err = err; }
            @Override public void setExitCallback(org.apache.sshd.server.ExitCallback callback) { this.callback = callback; }

            @Override
            public void start(org.apache.sshd.server.channel.ChannelSession channel, org.apache.sshd.server.Environment env) throws IOException {
                out.write(("EXEC:" + command + "\n").getBytes(StandardCharsets.UTF_8));
                out.flush();
                callback.onExit(0);
            }

            @Override
            public void destroy(org.apache.sshd.server.channel.ChannelSession channel) {}
        });

        sshd.start();
        int port = sshd.getPort();
        MainActivity.SSHBridge bridge = new MainActivity.SSHBridge();

        try {
            // 1. Password authentication succeeds and executes real command
            JSONObject passOk = new JSONObject(bridge.connect("127.0.0.1", port, "testuser", "password", "realS3cr3t!", ""));
            assertTrue("Expected password auth to succeed: " + passOk, passOk.getBoolean("success"));
            assertTrue(bridge.isConnected());

            JSONObject execRes = new JSONObject(bridge.execCommand("uname -a"));
            assertTrue(execRes.getBoolean("success"));
            assertEquals(0, execRes.getInt("exitCode"));
            assertEquals("EXEC:uname -a\n", execRes.getString("stdout"));
            bridge.disconnect();
            assertFalse(bridge.isConnected());

            // 2. Keyboard-interactive authentication succeeds
            JSONObject kbdOk = new JSONObject(bridge.connect("127.0.0.1", port, "kbduser", "password", "kbdS3cr3t!", ""));
            assertTrue("Expected keyboard-interactive auth to succeed: " + kbdOk, kbdOk.getBoolean("success"));
            bridge.disconnect();

            // 3. Modern OpenSSH Ed25519 private key authentication succeeds
            JSONObject edOk = new JSONObject(bridge.connect("127.0.0.1", port, "keyuser", "key", "", edPrivateKeyPem));
            assertTrue("Expected Ed25519 OpenSSH key auth to succeed: " + edOk, edOk.getBoolean("success"));
            bridge.disconnect();

            // 3b. Passphrase-protected OpenSSH Ed25519 key succeeds with passphrase and fails without
            JSONObject edEncBad = new JSONObject(bridge.connect("127.0.0.1", port, "keyuser", "key", "wrongpass", edEncPrivateKeyPem));
            assertFalse(edEncBad.getBoolean("success"));
            JSONObject edEncOk = new JSONObject(bridge.connect("127.0.0.1", port, "keyuser", "key", "keyPassphrase!42", edEncPrivateKeyPem));
            assertTrue("Expected encrypted Ed25519 key auth to succeed: " + edEncOk, edEncOk.getBoolean("success"));
            bridge.disconnect();

            // 4. RSA SHA2 private key authentication succeeds
            JSONObject rsaOk = new JSONObject(bridge.connect("127.0.0.1", port, "keyuser", "key", "", rsaPrivateKeyPem));
            assertTrue("Expected RSA key auth to succeed: " + rsaOk, rsaOk.getBoolean("success"));
            bridge.disconnect();

            // 5. Wrong password fails cleanly with informative error
            JSONObject badPass = new JSONObject(bridge.connect("127.0.0.1", port, "testuser", "password", "wrongpass", ""));
            assertFalse(badPass.getBoolean("success"));
            assertTrue(badPass.getString("error").toLowerCase().contains("authentication failed"));
        } finally {
            bridge.shutdown();
            sshd.stop(true);
            Files.deleteIfExists(hostKeyFile);
            Files.deleteIfExists(edKeyPath);
            Files.deleteIfExists(tmpDir.resolve("id_ed25519.pub"));
            Files.deleteIfExists(edEncKeyPath);
            Files.deleteIfExists(tmpDir.resolve("id_ed25519_enc.pub"));
            Files.deleteIfExists(authKeysPath);
            Files.deleteIfExists(tmpDir);
        }
    }

    private static void runProcess(String... cmd) throws Exception {
        Process p = new ProcessBuilder(cmd).redirectErrorStream(true).start();
        int code = p.waitFor();
        if (code != 0) {
            throw new IllegalStateException("Command failed (" + code + "): " + String.join(" ", cmd));
        }
    }
}

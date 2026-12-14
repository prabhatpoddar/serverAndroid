package com.spacetotech.serverctl;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;

import com.jcraft.jsch.ChannelExec;
import com.jcraft.jsch.JSch;
import com.jcraft.jsch.JSchException;
import com.jcraft.jsch.Session;
import com.jcraft.jsch.UIKeyboardInteractive;
import com.jcraft.jsch.UserInfo;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Properties;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends AppCompatActivity {

    private static final int MAX_BACKUP_BYTES = 25 * 1024 * 1024;

    private WebView webView;
    private SSHBridge sshBridge;
    private BackupBridge backupBridge;
    private ValueCallback<Uri[]> filePathCallback;
    private ActivityResultLauncher<Intent> fileChooserLauncher;
    private final Object pendingBackupLock = new Object();
    private String pendingBackupBase64;
    private String pendingBackupFileName;
    private boolean webPageLoaded = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        fileChooserLauncher = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                result -> {
                    if (filePathCallback == null) {
                        return;
                    }
                    Uri[] results = null;
                    if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                        Intent data = result.getData();
                        if (data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                            int count = data.getClipData().getItemCount();
                            List<Uri> uris = new ArrayList<>(count);
                            for (int i = 0; i < count; i++) {
                                Uri uri = data.getClipData().getItemAt(i).getUri();
                                if (uri != null) {
                                    uris.add(uri);
                                }
                            }
                            if (!uris.isEmpty()) {
                                results = uris.toArray(new Uri[0]);
                            }
                        } else if (data.getData() != null) {
                            results = new Uri[]{data.getData()};
                        }
                    }
                    filePathCallback.onReceiveValue(results);
                    filePathCallback = null;
                }
        );

        webView = findViewById(R.id.webview);
        webView.setBackgroundColor(Color.parseColor("#090e1a"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings webSettings = webView.getSettings();
        webSettings.setJavaScriptEnabled(true);
        webSettings.setDomStorageEnabled(true);
        webSettings.setDatabaseEnabled(true);
        webSettings.setAllowFileAccess(true);
        webSettings.setAllowContentAccess(true);
        webSettings.setLoadWithOverviewMode(true);
        webSettings.setUseWideViewPort(true);
        webSettings.setCacheMode(WebSettings.LOAD_DEFAULT);

        sshBridge = new SSHBridge(webView);
        webView.addJavascriptInterface(sshBridge, "AndroidSSH");

        backupBridge = new BackupBridge();
        webView.addJavascriptInterface(backupBridge, "AndroidBackup");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                webPageLoaded = true;
                notifyExternalBackupIfPending();
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams fileChooserParams) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                    filePathCallback = null;
                }
                filePathCallback = callback;

                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                if (fileChooserParams != null && fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }

                try {
                    fileChooserLauncher.launch(intent);
                    return true;
                } catch (Exception e) {
                    if (filePathCallback != null) {
                        filePathCallback.onReceiveValue(null);
                        filePathCallback = null;
                    }
                    return false;
                }
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView != null && webPageLoaded) {
                    final OnBackPressedCallback callback = this;
                    webView.evaluateJavascript(
                            "(function(){ return !!(window.__handleAndroidBack && window.__handleAndroidBack()); })();",
                            value -> {
                                if ("true".equals(value)) {
                                    return;
                                }
                                if (webView.canGoBack()) {
                                    webView.goBack();
                                } else {
                                    callback.setEnabled(false);
                                    getOnBackPressedDispatcher().onBackPressed();
                                }
                            }
                    );
                } else if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                }
            }
        });

        handleIncomingIntent(getIntent());
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    @SuppressWarnings("deprecation")
    private void handleIncomingIntent(Intent intent) {
        if (intent == null) {
            return;
        }
        String action = intent.getAction();
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(action)) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(action)) {
            uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        }
        if (uri == null) {
            return;
        }

        final Uri targetUri = uri;
        new Thread(() -> {
            try {
                byte[] bytes = readUriBytes(targetUri, MAX_BACKUP_BYTES);
                if (bytes == null || bytes.length == 0) {
                    return;
                }
                String fileName = resolveUriFileName(targetUri);
                String encoded = Base64.encodeToString(bytes, Base64.NO_WRAP);
                synchronized (pendingBackupLock) {
                    pendingBackupBase64 = encoded;
                    pendingBackupFileName = fileName;
                }
                notifyExternalBackupIfPending();
            } catch (Exception ignored) {
            }
        }).start();
    }

    private void notifyExternalBackupIfPending() {
        boolean hasPending;
        synchronized (pendingBackupLock) {
            hasPending = pendingBackupBase64 != null && !pendingBackupBase64.isEmpty();
        }
        if (hasPending && webPageLoaded && webView != null) {
            webView.post(() -> webView.evaluateJavascript(
                    "window.__onExternalBackupReady && window.__onExternalBackupReady();",
                    null
            ));
        }
    }

    private byte[] readUriBytes(Uri uri, int maxBytes) throws Exception {
        try (InputStream is = getContentResolver().openInputStream(uri)) {
            if (is == null) {
                return null;
            }
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int total = 0;
            int read;
            while ((read = is.read(chunk)) != -1) {
                total += read;
                if (total > maxBytes) {
                    throw new IllegalStateException("Backup file exceeds maximum supported size");
                }
                buffer.write(chunk, 0, read);
            }
            return buffer.toByteArray();
        }
    }

    private String resolveUriFileName(Uri uri) {
        String name = null;
        if ("content".equalsIgnoreCase(uri.getScheme())) {
            try (Cursor cursor = getContentResolver().query(
                    uri,
                    new String[]{OpenableColumns.DISPLAY_NAME},
                    null,
                    null,
                    null
            )) {
                if (cursor != null && cursor.moveToFirst()) {
                    int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (idx >= 0) {
                        name = cursor.getString(idx);
                    }
                }
            } catch (Exception ignored) {
            }
        }
        if (name == null || name.trim().isEmpty()) {
            name = uri.getLastPathSegment();
        }
        if (name == null || name.trim().isEmpty()) {
            return "ServerCTL_Backup.vault";
        }
        return name.trim();
    }

    public class BackupBridge {
        @JavascriptInterface
        public String parseBackupBase64(String base64Data, String password) {
            try {
                String clean = base64Data != null ? base64Data.trim() : "";
                if (clean.isEmpty()) {
                    return "{\"success\":false,\"errorCode\":\"EMPTY_FILE\",\"error\":\"No backup data provided.\"}";
                }
                byte[] bytes = Base64.decode(clean, Base64.DEFAULT);
                return VaultBackupHelper.parseBackupToJson(bytes, password);
            } catch (IllegalArgumentException e) {
                return "{\"success\":false,\"errorCode\":\"DECODE_ERROR\",\"error\":\"Failed to decode backup file bytes.\"}";
            }
        }

        @JavascriptInterface
        public String consumePendingExternalBackup() {
            JSONObject res = new JSONObject();
            try {
                String b64;
                String fname;
                synchronized (pendingBackupLock) {
                    b64 = pendingBackupBase64;
                    fname = pendingBackupFileName;
                    pendingBackupBase64 = null;
                    pendingBackupFileName = null;
                }
                if (b64 != null && !b64.isEmpty()) {
                    res.put("hasPending", true);
                    res.put("base64", b64);
                    res.put("fileName", fname != null ? fname : "ServerCTL_Backup.vault");
                } else {
                    res.put("hasPending", false);
                }
            } catch (Exception ignored) {
            }
            return res.toString();
        }
    }

    @Override
    protected void onDestroy() {
        if (sshBridge != null) {
            sshBridge.shutdown();
        }
        super.onDestroy();
    }

    public static class SSHBridge {
        private static final int CONNECT_TIMEOUT_MS = 15000;
        private static final int SOCKET_TIMEOUT_MS = 20000;
        private static final int COMMAND_TIMEOUT_MS = 15000;
        private static final int SERVER_ALIVE_INTERVAL_MS = 15000;

        private final WebView webView;
        private final ExecutorService executor = Executors.newCachedThreadPool();
        private final Object sessionLock = new Object();
        private Session session;

        public SSHBridge() {
            this(null);
        }

        public SSHBridge(WebView webView) {
            this.webView = webView;
        }

        @JavascriptInterface
        public void connectAsync(String requestId, String host, int port, String user, String authType, String password, String privateKey) {
            executor.submit(() -> {
                String json = connect(host, port, user, authType, password, privateKey);
                dispatchAsyncResult(requestId, json);
            });
        }

        @JavascriptInterface
        public void execCommandAsync(String requestId, String command) {
            executor.submit(() -> {
                String json = execCommand(command);
                dispatchAsyncResult(requestId, json);
            });
        }

        private void dispatchAsyncResult(String requestId, String jsonPayload) {
            if (webView == null) {
                return;
            }
            String safeId = JSONObject.quote(requestId != null ? requestId : "");
            String safePayload = JSONObject.quote(jsonPayload != null ? jsonPayload : "{}");
            String js = "window.__onNativeSSHResult && window.__onNativeSSHResult(" + safeId + ", " + safePayload + ");";
            webView.post(() -> webView.evaluateJavascript(js, null));
        }

        @JavascriptInterface
        public String connect(String host, int port, String user, String authType, String password, String privateKey) {
            JSONObject res = new JSONObject();
            Session newSession = null;
            try {
                String cleanHost = host != null ? host.trim() : "";
                String cleanUser = user != null ? user.trim() : "";
                int effectivePort = port > 0 ? port : 22;
                boolean isKeyAuth = "key".equalsIgnoreCase(authType != null ? authType.trim() : "");

                if (cleanHost.isEmpty()) {
                    return errorJson("Host is required");
                }
                if (cleanUser.isEmpty()) {
                    return errorJson("Username is required");
                }

                JSch jsch = new JSch();
                if (isKeyAuth) {
                    if (privateKey == null || privateKey.trim().isEmpty()) {
                        return errorJson("Private key (.pem / OpenSSH key) is required for key authentication");
                    }
                    String normalizedKey = normalizePrivateKey(privateKey);
                    byte[] passphraseBytes = (password != null && !password.isEmpty())
                            ? password.getBytes(StandardCharsets.UTF_8)
                            : null;
                    jsch.addIdentity("mobile-key", normalizedKey.getBytes(StandardCharsets.UTF_8), null, passphraseBytes);
                }

                newSession = jsch.getSession(cleanUser, cleanHost, effectivePort);

                Properties config = new Properties();
                config.put("StrictHostKeyChecking", "no");

                if (isKeyAuth) {
                    config.put("PreferredAuthentications", "publickey");
                    newSession.setUserInfo(new SSHUserInfo(null, password));
                } else {
                    config.put("PreferredAuthentications", "password,keyboard-interactive");
                    newSession.setUserInfo(new SSHUserInfo(password, null));
                }

                newSession.setConfig(config);
                newSession.setServerAliveInterval(SERVER_ALIVE_INTERVAL_MS);
                newSession.setServerAliveCountMax(3);
                newSession.setTimeout(SOCKET_TIMEOUT_MS);
                newSession.connect(CONNECT_TIMEOUT_MS);

                Session oldSession;
                synchronized (sessionLock) {
                    oldSession = this.session;
                    this.session = newSession;
                }
                if (oldSession != null && oldSession.isConnected()) {
                    try {
                        oldSession.disconnect();
                    } catch (Exception ignored) {
                    }
                }

                res.put("success", true);
                res.put("message", "Connected successfully");
            } catch (Exception e) {
                if (newSession != null && newSession.isConnected()) {
                    try {
                        newSession.disconnect();
                    } catch (Exception ignored) {
                    }
                }
                return errorJson(formatSSHError(e, authType));
            }
            return res.toString();
        }

        @JavascriptInterface
        public String execCommand(String command) {
            JSONObject res = new JSONObject();
            ChannelExec channel = null;
            try {
                Session activeSession;
                synchronized (sessionLock) {
                    activeSession = this.session;
                }
                if (activeSession == null || !activeSession.isConnected()) {
                    res.put("success", false);
                    res.put("error", "SSH session is not connected");
                    res.put("exitCode", 1);
                    return res.toString();
                }

                channel = (ChannelExec) activeSession.openChannel("exec");
                channel.setCommand(command != null ? command : "");

                InputStream stdoutStream = channel.getInputStream();
                InputStream stderrStream = channel.getErrStream();

                channel.connect(5000);

                ByteArrayOutputStream stdoutBuffer = new ByteArrayOutputStream();
                ByteArrayOutputStream stderrBuffer = new ByteArrayOutputStream();

                long startTime = System.currentTimeMillis();
                byte[] tmp = new byte[4096];
                boolean timedOut = false;

                while (true) {
                    int readOut = drainAvailable(stdoutStream, stdoutBuffer, tmp);
                    int readErr = drainAvailable(stderrStream, stderrBuffer, tmp);

                    if (channel.isClosed()) {
                        drainAvailable(stdoutStream, stdoutBuffer, tmp);
                        drainAvailable(stderrStream, stderrBuffer, tmp);
                        break;
                    }
                    if (System.currentTimeMillis() - startTime > COMMAND_TIMEOUT_MS) {
                        timedOut = true;
                        stderrBuffer.write("\n[Command timed out after 15s]".getBytes(StandardCharsets.UTF_8));
                        break;
                    }
                    if (readOut == 0 && readErr == 0) {
                        try {
                            Thread.sleep(5);
                        } catch (InterruptedException ie) {
                            Thread.currentThread().interrupt();
                            break;
                        }
                    }
                }

                int exitCode = timedOut ? 124 : (channel.isClosed() ? channel.getExitStatus() : 1);
                channel.disconnect();

                res.put("success", !timedOut);
                res.put("stdout", stdoutBuffer.toString(StandardCharsets.UTF_8.name()));
                res.put("stderr", stderrBuffer.toString(StandardCharsets.UTF_8.name()));
                res.put("exitCode", exitCode);
            } catch (Exception e) {
                if (channel != null && channel.isConnected()) {
                    try {
                        channel.disconnect();
                    } catch (Exception ignored) {
                    }
                }
                try {
                    res.put("success", false);
                    res.put("error", e.getMessage() != null ? e.getMessage() : e.toString());
                    res.put("exitCode", 1);
                } catch (Exception ignored) {
                }
            }
            return res.toString();
        }

        @JavascriptInterface
        public void disconnect() {
            Session activeSession;
            synchronized (sessionLock) {
                activeSession = this.session;
                this.session = null;
            }
            if (activeSession != null && activeSession.isConnected()) {
                activeSession.disconnect();
            }
        }

        @JavascriptInterface
        public boolean isConnected() {
            synchronized (sessionLock) {
                return session != null && session.isConnected();
            }
        }

        public void shutdown() {
            disconnect();
            executor.shutdownNow();
        }

        static String normalizePrivateKey(String rawKey) {
            String normalized = rawKey.replace("\r\n", "\n").replace("\r", "\n").trim();
            return normalized + "\n";
        }

        private static int drainAvailable(InputStream stream, ByteArrayOutputStream out, byte[] buffer) throws Exception {
            int totalRead = 0;
            while (stream.available() > 0) {
                int read = stream.read(buffer, 0, buffer.length);
                if (read < 0) {
                    break;
                }
                out.write(buffer, 0, read);
                totalRead += read;
            }
            return totalRead;
        }

        private static String errorJson(String message) {
            JSONObject res = new JSONObject();
            try {
                res.put("success", false);
                res.put("error", message);
            } catch (Exception ignored) {
            }
            return res.toString();
        }

        private static String formatSSHError(Exception e, String authType) {
            String rawMsg = e.getMessage() != null ? e.getMessage() : e.toString();
            Throwable cause = e.getCause();
            String causeMsg = (cause != null && cause.getMessage() != null) ? cause.getMessage() : "";

            if (cause instanceof UnknownHostException || rawMsg.contains("UnknownHostException")) {
                return "Unknown host: could not resolve server address (" + rawMsg + ")";
            }
            if (cause instanceof ConnectException || rawMsg.contains("ECONNREFUSED") || rawMsg.contains("Connection refused")) {
                return "Connection refused: verify SSH server is running and port is open (" + rawMsg + ")";
            }
            if (cause instanceof SocketTimeoutException || rawMsg.toLowerCase().contains("timeout") || rawMsg.toLowerCase().contains("timed out")) {
                return "Connection timed out: server unreachable or blocked by firewall (" + rawMsg + ")";
            }
            if (rawMsg.contains("invalid privatekey") || rawMsg.contains("USERAUTH fail") && "key".equalsIgnoreCase(authType)) {
                return "Invalid private key or wrong passphrase (" + rawMsg + ")";
            }
            if (rawMsg.contains("Auth fail") || rawMsg.contains("Auth cancel")) {
                if ("key".equalsIgnoreCase(authType)) {
                    return "Authentication failed: server rejected the private key (verify username, authorized_keys, and key passphrase). [" + rawMsg + "]";
                }
                return "Authentication failed: invalid username or password, or password login disabled on server. [" + rawMsg + "]";
            }
            if (!causeMsg.isEmpty() && !rawMsg.contains(causeMsg)) {
                return rawMsg + " (" + causeMsg + ")";
            }
            if (e instanceof JSchException) {
                return rawMsg;
            }
            return rawMsg;
        }
    }

    private static class SSHUserInfo implements UserInfo, UIKeyboardInteractive {
        private final String password;
        private final String passphrase;
        private int passwordAttempts = 0;
        private int kbdAttempts = 0;

        SSHUserInfo(String password, String passphrase) {
            this.password = password;
            this.passphrase = passphrase;
        }

        @Override
        public String getPassphrase() {
            return passphrase;
        }

        @Override
        public String getPassword() {
            return password;
        }

        @Override
        public boolean promptPassword(String message) {
            if (password == null || passwordAttempts > 0) {
                return false;
            }
            passwordAttempts++;
            return true;
        }

        @Override
        public boolean promptPassphrase(String message) {
            return passphrase != null;
        }

        @Override
        public boolean promptYesNo(String message) {
            return true;
        }

        @Override
        public void showMessage(String message) {
        }

        @Override
        public String[] promptKeyboardInteractive(String destination, String name, String instruction, String[] prompt, boolean[] echo) {
            if (password == null || prompt == null || kbdAttempts > 0) {
                return null;
            }
            kbdAttempts++;
            String[] responses = new String[prompt.length];
            for (int i = 0; i < prompt.length; i++) {
                if (echo != null && i < echo.length && echo[i]) {
                    responses[i] = "";
                } else {
                    responses[i] = password;
                }
            }
            return responses;
        }
    }
}

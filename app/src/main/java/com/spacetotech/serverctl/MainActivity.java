package com.spacetotech.serverctl;

import android.annotation.SuppressLint;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.appcompat.app.AppCompatActivity;

import com.jcraft.jsch.ChannelExec;
import com.jcraft.jsch.JSch;
import com.jcraft.jsch.Session;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Properties;

public class MainActivity extends AppCompatActivity {

    private WebView webView;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        webView = findViewById(R.id.webview);

        WebSettings webSettings = webView.getSettings();
        webSettings.setJavaScriptEnabled(true);
        webSettings.setDomStorageEnabled(true);
        webSettings.setDatabaseEnabled(true);
        webSettings.setAllowFileAccess(true);
        webSettings.setAllowContentAccess(true);
        webSettings.setLoadWithOverviewMode(true);
        webSettings.setUseWideViewPort(true);
        webSettings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new SSHBridge(), "AndroidSSH");

        webView.setWebViewClient(new WebViewClient());
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    public static class SSHBridge {
        private Session session;

        @JavascriptInterface
        public String connect(String host, int port, String user, String authType, String password, String privateKey) {
            JSONObject res = new JSONObject();
            try {
                if (session != null && session.isConnected()) {
                    session.disconnect();
                }

                JSch jsch = new JSch();
                if ("key".equalsIgnoreCase(authType) && privateKey != null && !privateKey.trim().isEmpty()) {
                    byte[] passphraseBytes = (password != null && !password.isEmpty()) ? password.getBytes(StandardCharsets.UTF_8) : null;
                    jsch.addIdentity("id_rsa_mobile", privateKey.getBytes(StandardCharsets.UTF_8), null, passphraseBytes);
                }

                Session newSession = jsch.getSession(user, host, port > 0 ? port : 22);
                if (!"key".equalsIgnoreCase(authType) && password != null && !password.isEmpty()) {
                    newSession.setPassword(password);
                }

                Properties config = new Properties();
                config.put("StrictHostKeyChecking", "no");
                config.put("PreferredAuthentications", "publickey,keyboard-interactive,password");
                newSession.setConfig(config);
                newSession.setTimeout(12000);
                newSession.connect(12000);

                this.session = newSession;
                res.put("success", true);
                res.put("message", "Connected successfully");
            } catch (Exception e) {
                try {
                    res.put("success", false);
                    res.put("error", e.getMessage() != null ? e.getMessage() : e.toString());
                } catch (Exception ignored) {}
            }
            return res.toString();
        }

        @JavascriptInterface
        public String execCommand(String command) {
            JSONObject res = new JSONObject();
            try {
                if (session == null || !session.isConnected()) {
                    res.put("success", false);
                    res.put("error", "SSH session is not connected");
                    return res.toString();
                }

                ChannelExec channel = (ChannelExec) session.openChannel("exec");
                channel.setCommand(command);

                InputStream stdoutStream = channel.getInputStream();
                InputStream stderrStream = channel.getErrStream();

                channel.connect(5000);

                ByteArrayOutputStream stdoutBuffer = new ByteArrayOutputStream();
                ByteArrayOutputStream stderrBuffer = new ByteArrayOutputStream();

                long startTime = System.currentTimeMillis();
                long timeoutMs = 15000;
                byte[] tmp = new byte[1024];
                while (true) {
                    while (stdoutStream.available() > 0) {
                        int i = stdoutStream.read(tmp, 0, 1024);
                        if (i < 0) break;
                        stdoutBuffer.write(tmp, 0, i);
                    }
                    while (stderrStream.available() > 0) {
                        int i = stderrStream.read(tmp, 0, 1024);
                        if (i < 0) break;
                        stderrBuffer.write(tmp, 0, i);
                    }
                    if (channel.isClosed()) {
                        if (stdoutStream.available() > 0 || stderrStream.available() > 0) continue;
                        break;
                    }
                    if (System.currentTimeMillis() - startTime > timeoutMs) {
                        stderrBuffer.write("\n[Command timed out after 15s]".getBytes(StandardCharsets.UTF_8));
                        break;
                    }
                    try { Thread.sleep(50); } catch (Exception ignored) {}
                }

                int exitCode = channel.isClosed() ? channel.getExitStatus() : 124;
                channel.disconnect();

                res.put("success", true);
                res.put("stdout", stdoutBuffer.toString("UTF-8"));
                res.put("stderr", stderrBuffer.toString("UTF-8"));
                res.put("exitCode", exitCode);

            } catch (Exception e) {
                try {
                    res.put("success", false);
                    res.put("error", e.getMessage() != null ? e.getMessage() : e.toString());
                } catch (Exception ignored) {}
            }
            return res.toString();
        }

        @JavascriptInterface
        public void disconnect() {
            if (session != null && session.isConnected()) {
                session.disconnect();
                session = null;
            }
        }

        @JavascriptInterface
        public boolean isConnected() {
            return session != null && session.isConnected();
        }
    }
}

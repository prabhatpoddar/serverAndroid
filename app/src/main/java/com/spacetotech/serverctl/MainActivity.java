package com.spacetotech.serverctl;

import android.animation.ObjectAnimator;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.TypedValue;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.OvershootInterpolator;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.jcraft.jsch.ChannelExec;
import com.jcraft.jsch.JSch;
import com.jcraft.jsch.JSchException;
import com.jcraft.jsch.Session;
import com.jcraft.jsch.UIKeyboardInteractive;
import com.jcraft.jsch.UserInfo;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Properties;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends AppCompatActivity {

    private static final int MAX_BACKUP_BYTES = 25 * 1024 * 1024;
    private static final String ASSET_INDEX_URL = "file:///android_asset/www/index.html";
    private static final String THEME_PREFS_NAME = "opsdeck_ui_prefs";
    private static final String KEY_APP_THEME = "app_theme";

    private View rootContainer;
    private WebView webView;
    private SSHBridge sshBridge;
    private BackupBridge backupBridge;
    private AppLockBridge appLockBridge;
    private ThemeBridge themeBridge;
    private AiChatBridge aiChatBridge;
    private ValueCallback<Uri[]> filePathCallback;
    private ActivityResultLauncher<Intent> fileChooserLauncher;
    private ActivityResultLauncher<Intent> screenLockLauncher;
    private final Object pendingBackupLock = new Object();
    private String pendingBackupBase64;
    private String pendingBackupFileName;
    private boolean webPageLoaded = false;

    // App Lock State & Views
    private AppLockHelper appLockHelper;
    private View appLockOverlay;
    private ImageView lockHeroIcon;
    private TextView lockTitleText;
    private TextView lockSubtitleText;
    private View lockPinSection;
    private LinearLayout pinDotsContainer;
    private TextView lockPinStatusText;
    private View pinKeyBiometric;
    private View lockNativePromptSection;
    private TextView lockNativeStatusText;
    private Button btnUnlockNative;
    private Button btnUnlockFallback;

    private final StringBuilder enteredPin = new StringBuilder();
    private final Handler lockUiHandler = new Handler(Looper.getMainLooper());
    private Runnable lockoutCountdownRunnable;
    private volatile boolean isAppLocked = false;
    private boolean hasAutoPromptedForCurrentLock = false;
    private boolean promptActive = false;
    private boolean suppressBackgroundLock = false;
    private long lastBackgroundElapsedMs = 0L;
    private long settingsAuthValidUntilElapsed = 0L;
    private AuthActionCallback pendingScreenLockCallback;

    private interface AuthActionCallback {
        void onSuccess();
        void onFailure(String errorMessage, boolean cancelled);
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        setContentView(R.layout.activity_main);

        rootContainer = findViewById(R.id.rootContainer);
        if (rootContainer != null) {
            ViewCompat.setOnApplyWindowInsetsListener(rootContainer, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
                return WindowInsetsCompat.CONSUMED;
            });
        }

        appLockHelper = new AppLockHelper(this);
        initAppLockViews();
        updateSecureWindowFlag();

        screenLockLauncher = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                result -> {
                    promptActive = false;
                    suppressBackgroundLock = false;
                    lastBackgroundElapsedMs = 0L;
                    AuthActionCallback callback = pendingScreenLockCallback;
                    pendingScreenLockCallback = null;
                    if (callback == null) {
                        return;
                    }
                    if (result.getResultCode() == Activity.RESULT_OK) {
                        callback.onSuccess();
                    } else {
                        callback.onFailure("Screen lock authentication cancelled", true);
                    }
                }
        );

        fileChooserLauncher = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                result -> {
                    suppressBackgroundLock = false;
                    lastBackgroundElapsedMs = 0L;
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

        boolean isDebuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(isDebuggable);

        webView = findViewById(R.id.webview);
        webView.setBackgroundColor(Color.parseColor("#000000"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings webSettings = webView.getSettings();
        webSettings.setJavaScriptEnabled(true);
        webSettings.setDomStorageEnabled(true);
        webSettings.setDatabaseEnabled(true);
        webSettings.setAllowFileAccess(false);
        webSettings.setAllowContentAccess(false);
        webSettings.setAllowFileAccessFromFileURLs(false);
        webSettings.setAllowUniversalAccessFromFileURLs(false);
        webSettings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        webSettings.setGeolocationEnabled(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            webSettings.setSafeBrowsingEnabled(true);
        }
        webSettings.setLoadWithOverviewMode(true);
        webSettings.setUseWideViewPort(true);
        webSettings.setCacheMode(WebSettings.LOAD_DEFAULT);

        sshBridge = new SSHBridge(webView, () -> isAppLocked);
        webView.addJavascriptInterface(sshBridge, "AndroidSSH");

        backupBridge = new BackupBridge();
        webView.addJavascriptInterface(backupBridge, "AndroidBackup");

        appLockBridge = new AppLockBridge();
        webView.addJavascriptInterface(appLockBridge, "AndroidAppLock");

        themeBridge = new ThemeBridge();
        webView.addJavascriptInterface(themeBridge, "AndroidTheme");
        applyNativeTheme(getSavedNativeTheme());

        aiChatBridge = new AiChatBridge(this, webView, () -> isAppLocked, sshBridge);
        webView.addJavascriptInterface(aiChatBridge, "AndroidAiChat");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request != null ? request.getUrl() : null;
                return !isAllowedAssetUri(url);
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request != null ? request.getUrl() : null;
                if (!isAllowedAssetUri(url)) {
                    return new WebResourceResponse(
                            "text/plain",
                            "UTF-8",
                            403,
                            "Forbidden",
                            null,
                            new ByteArrayInputStream(new byte[0])
                    );
                }
                return super.shouldInterceptRequest(view, request);
            }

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
                    suppressBackgroundLock = true;
                    fileChooserLauncher.launch(intent);
                    return true;
                } catch (Exception e) {
                    suppressBackgroundLock = false;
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
                if (isAppLocked) {
                    moveTaskToBack(true);
                    return;
                }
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

        if (appLockHelper.isEnabled()) {
            lockApp(false);
        }

        handleIncomingIntent(getIntent());
        webView.loadUrl(ASSET_INDEX_URL);
    }

    private static boolean isAllowedAssetUri(Uri uri) {
        if (uri == null || !"file".equalsIgnoreCase(uri.getScheme())) {
            return false;
        }
        String path = uri.getPath();
        if (path == null || path.contains("..")) {
            return false;
        }
        return path.startsWith("/android_asset/www/");
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (!isAppLocked && appLockHelper.shouldLockOnForeground(lastBackgroundElapsedMs, SystemClock.elapsedRealtime())) {
            lockApp(false);
        }
        lastBackgroundElapsedMs = 0L;

        if (isAppLocked && !hasAutoPromptedForCurrentLock && !promptActive) {
            hasAutoPromptedForCurrentLock = true;
            if (appLockOverlay != null) {
                appLockOverlay.post(this::triggerAutoUnlockPromptIfApplicable);
            }
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (!suppressBackgroundLock && !isChangingConfigurations()) {
            lastBackgroundElapsedMs = SystemClock.elapsedRealtime();
            hasAutoPromptedForCurrentLock = false;
        }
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
        if (uri == null || !isSafeIncomingBackupUri(uri)) {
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
        if (hasPending && !isAppLocked && webPageLoaded && webView != null) {
            webView.post(() -> webView.evaluateJavascript(
                    "window.__onExternalBackupReady && window.__onExternalBackupReady();",
                    null
            ));
        }
    }

    private boolean isSafeIncomingBackupUri(Uri uri) {
        String scheme = uri.getScheme();
        if (scheme == null) {
            return false;
        }
        if ("content".equalsIgnoreCase(scheme)) {
            String authority = uri.getAuthority();
            if (authority != null && authority.startsWith(getPackageName())) {
                return false;
            }
            return true;
        }
        if ("file".equalsIgnoreCase(scheme)) {
            String rawPath = uri.getPath();
            if (rawPath == null || rawPath.trim().isEmpty()) {
                return false;
            }
            try {
                String canonical = new File(rawPath).getCanonicalPath();
                String appDataDir = getApplicationInfo().dataDir;
                if (appDataDir != null) {
                    String canonicalAppData = new File(appDataDir).getCanonicalPath();
                    if (canonical.equals(canonicalAppData) || canonical.startsWith(canonicalAppData + File.separator)) {
                        return false;
                    }
                }
                if (canonical.startsWith("/proc/") || canonical.startsWith("/sys/")) {
                    return false;
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }
        return false;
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

    private String normalizeThemeId(String themeId) {
        if ("default".equals(themeId) || "light".equals(themeId)) {
            return themeId;
        }
        return "dark";
    }

    private String getSavedNativeTheme() {
        SharedPreferences prefs = getSharedPreferences(THEME_PREFS_NAME, Context.MODE_PRIVATE);
        return normalizeThemeId(prefs.getString(KEY_APP_THEME, "dark"));
    }

    private void applyNativeTheme(String themeId) {
        String normalized = normalizeThemeId(themeId);
        int bgColor;
        if ("dark".equals(normalized)) {
            bgColor = Color.parseColor("#000000");
        } else if ("light".equals(normalized)) {
            bgColor = Color.parseColor("#f4f6fa");
        } else {
            bgColor = Color.parseColor("#090e1a");
        }
        if (webView != null) {
            webView.setBackgroundColor(bgColor);
        }
        if (!isAppLocked) {
            applySystemBarsForTheme(normalized);
        }
    }

    private void applySystemBarsForTheme(String themeId) {
        String normalized = normalizeThemeId(themeId);
        int statusColor;
        int navColor;
        boolean lightIcons;
        if ("dark".equals(normalized)) {
            statusColor = Color.parseColor("#000000");
            navColor = Color.parseColor("#000000");
            lightIcons = false;
        } else if ("light".equals(normalized)) {
            statusColor = Color.parseColor("#ffffff");
            navColor = Color.parseColor("#ffffff");
            lightIcons = true;
        } else {
            statusColor = Color.parseColor("#090e1a");
            navColor = Color.parseColor("#090e1a");
            lightIcons = false;
        }

        if (rootContainer != null) {
            rootContainer.setBackgroundColor(statusColor);
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            getWindow().setStatusBarColor(statusColor);
            getWindow().setNavigationBarColor(navColor);
        }
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(lightIcons);
            controller.setAppearanceLightNavigationBars(lightIcons);
        }
    }

    public class ThemeBridge {
        @JavascriptInterface
        public String getTheme() {
            return getSavedNativeTheme();
        }

        @JavascriptInterface
        public void setTheme(String themeId) {
            final String normalized = normalizeThemeId(themeId);
            getSharedPreferences(THEME_PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putString(KEY_APP_THEME, normalized)
                    .apply();
            runOnUiThread(() -> applyNativeTheme(normalized));
        }
    }

    public class BackupBridge {
        @JavascriptInterface
        public String parseBackupBase64(String base64Data, String password) {
            if (isAppLocked) {
                return "{\"success\":false,\"errorCode\":\"APP_LOCKED\",\"error\":\"Unlock OpsDeck before importing a backup.\"}";
            }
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
                if (isAppLocked) {
                    res.put("hasPending", false);
                    return res.toString();
                }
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
        stopLockoutCountdown();
        if (sshBridge != null) {
            sshBridge.shutdown();
        }
        if (aiChatBridge != null) {
            aiChatBridge.shutdown();
        }
        super.onDestroy();
    }

    // ========================================================================
    // APP LOCK UI, BIOMETRIC / SCREEN LOCK & JS BRIDGE
    // ========================================================================

    private void initAppLockViews() {
        appLockOverlay = findViewById(R.id.appLockOverlay);
        lockHeroIcon = findViewById(R.id.lockHeroIcon);
        lockTitleText = findViewById(R.id.lockTitleText);
        lockSubtitleText = findViewById(R.id.lockSubtitleText);
        lockPinSection = findViewById(R.id.lockPinSection);
        pinDotsContainer = findViewById(R.id.pinDotsContainer);
        lockPinStatusText = findViewById(R.id.lockPinStatusText);
        pinKeyBiometric = findViewById(R.id.pinKeyBiometric);
        lockNativePromptSection = findViewById(R.id.lockNativePromptSection);
        lockNativeStatusText = findViewById(R.id.lockNativeStatusText);
        btnUnlockNative = findViewById(R.id.btnUnlockNative);
        btnUnlockFallback = findViewById(R.id.btnUnlockFallback);

        int[] digitIds = {
                R.id.pinKey0, R.id.pinKey1, R.id.pinKey2, R.id.pinKey3, R.id.pinKey4,
                R.id.pinKey5, R.id.pinKey6, R.id.pinKey7, R.id.pinKey8, R.id.pinKey9
        };
        for (int i = 0; i < digitIds.length; i++) {
            final char digit = (char) ('0' + i);
            View keyView = findViewById(digitIds[i]);
            if (keyView != null) {
                attachPinKeySpringEffect(keyView);
                keyView.setOnClickListener(v -> onPinDigitPressed(digit, v));
            }
        }

        View backspaceKey = findViewById(R.id.pinKeyBackspace);
        if (backspaceKey != null) {
            attachPinKeySpringEffect(backspaceKey);
            backspaceKey.setOnClickListener(v -> {
                v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                if (enteredPin.length() > 0) {
                    enteredPin.deleteCharAt(enteredPin.length() - 1);
                    updatePinDots(false);
                }
            });
        }

        if (pinKeyBiometric != null) {
            attachPinKeySpringEffect(pinKeyBiometric);
            pinKeyBiometric.setOnClickListener(v -> {
                v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                promptBiometricForUnlock();
            });
        }

        if (btnUnlockNative != null) {
            btnUnlockNative.setOnClickListener(v -> {
                String mode = appLockHelper.getMode();
                if (AppLockHelper.MODE_SCREEN_LOCK.equals(mode)) {
                    promptScreenLockForUnlock();
                } else {
                    promptBiometricForUnlock();
                }
            });
        }

        if (btnUnlockFallback != null) {
            btnUnlockFallback.setOnClickListener(v -> promptScreenLockForUnlock());
        }
    }

    private void updateSecureWindowFlag() {
        if (appLockHelper != null && appLockHelper.isEnabled()) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
    }

    private void hideSoftKeyboard() {
        View current = getCurrentFocus();
        if (current == null && webView != null) {
            current = webView;
        }
        if (current != null) {
            InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null) {
                imm.hideSoftInputFromWindow(current.getWindowToken(), 0);
            }
            current.clearFocus();
        }
    }

    private void lockApp(boolean autoPromptNow) {
        if (appLockHelper == null || !appLockHelper.isEnabled()) {
            return;
        }
        isAppLocked = true;
        hasAutoPromptedForCurrentLock = false;
        enteredPin.setLength(0);
        stopLockoutCountdown();
        hideSoftKeyboard();

        if (webView != null) {
            webView.animate().cancel();
            webView.setVisibility(View.INVISIBLE);
            webView.setAlpha(0f);
        }
        if (appLockOverlay != null) {
            appLockOverlay.animate().cancel();
            if (appLockOverlay.getVisibility() != View.VISIBLE) {
                appLockOverlay.setAlpha(0f);
                appLockOverlay.setScaleX(0.96f);
                appLockOverlay.setScaleY(0.96f);
                appLockOverlay.setVisibility(View.VISIBLE);
                appLockOverlay.animate()
                        .alpha(1f)
                        .scaleX(1f)
                        .scaleY(1f)
                        .setDuration(220)
                        .setInterpolator(new DecelerateInterpolator())
                        .start();
            } else {
                appLockOverlay.setAlpha(1f);
                appLockOverlay.setScaleX(1f);
                appLockOverlay.setScaleY(1f);
            }
        }
        applySystemBarsForTheme("dark");

        String mode = appLockHelper.getMode();
        if (AppLockHelper.MODE_PIN.equals(mode)) {
            int pinLength = appLockHelper.getPinLength();
            if (lockHeroIcon != null) lockHeroIcon.setImageResource(R.drawable.ic_lock_shield);
            if (lockTitleText != null) lockTitleText.setText("OpsDeck Locked");
            if (lockSubtitleText != null) {
                lockSubtitleText.setText("Enter your " + pinLength + "-digit PIN to unlock");
            }
            if (lockPinSection != null) lockPinSection.setVisibility(View.VISIBLE);
            if (lockNativePromptSection != null) lockNativePromptSection.setVisibility(View.GONE);
            rebuildPinDots(pinLength);
            updatePinDots(false);
            if (pinKeyBiometric != null) {
                boolean showBio = appLockHelper.isAllowBiometricWithPin() && isBiometricAvailable();
                pinKeyBiometric.setVisibility(showBio ? View.VISIBLE : View.INVISIBLE);
            }
            int lockoutSec = appLockHelper.getLockoutRemainingSeconds(System.currentTimeMillis());
            if (lockoutSec > 0) {
                startLockoutCountdown();
            } else if (lockPinStatusText != null) {
                lockPinStatusText.setText("");
            }
        } else if (AppLockHelper.MODE_FINGERPRINT.equals(mode)) {
            if (lockHeroIcon != null) lockHeroIcon.setImageResource(R.drawable.ic_fingerprint);
            if (lockTitleText != null) lockTitleText.setText("OpsDeck Locked");
            if (lockSubtitleText != null) lockSubtitleText.setText("Verify fingerprint to unlock");
            if (lockPinSection != null) lockPinSection.setVisibility(View.GONE);
            if (lockNativePromptSection != null) lockNativePromptSection.setVisibility(View.VISIBLE);
            if (btnUnlockNative != null) btnUnlockNative.setText("Unlock with Fingerprint");

            boolean bioReady = isBiometricAvailable();
            if (lockNativeStatusText != null) {
                lockNativeStatusText.setText(bioReady
                        ? "Confirm your fingerprint to access servers"
                        : getBiometricStatusMessage());
            }
            if (btnUnlockFallback != null) {
                btnUnlockFallback.setVisibility(!bioReady && isDeviceSecure() ? View.VISIBLE : View.GONE);
            }
        } else {
            if (lockHeroIcon != null) lockHeroIcon.setImageResource(R.drawable.ic_screen_lock);
            if (lockTitleText != null) lockTitleText.setText("OpsDeck Locked");
            if (lockSubtitleText != null) lockSubtitleText.setText("Use your device screen lock to continue");
            if (lockPinSection != null) lockPinSection.setVisibility(View.GONE);
            if (lockNativePromptSection != null) lockNativePromptSection.setVisibility(View.VISIBLE);
            if (btnUnlockNative != null) btnUnlockNative.setText("Unlock with Screen Lock");
            if (btnUnlockFallback != null) btnUnlockFallback.setVisibility(View.GONE);
            if (lockNativeStatusText != null) {
                lockNativeStatusText.setText(isDeviceSecure()
                        ? "Confirm your device PIN, pattern, or password"
                        : "Set a screen lock in Android Settings to authenticate");
            }
        }

        if (autoPromptNow && !promptActive && appLockOverlay != null) {
            hasAutoPromptedForCurrentLock = true;
            appLockOverlay.post(this::triggerAutoUnlockPromptIfApplicable);
        }
    }

    private void unlockApp() {
        stopLockoutCountdown();
        enteredPin.setLength(0);
        isAppLocked = false;
        hasAutoPromptedForCurrentLock = false;
        if (webView != null) {
            webView.animate().cancel();
            webView.setAlpha(0f);
            webView.setVisibility(View.VISIBLE);
            webView.animate()
                    .alpha(1f)
                    .setDuration(240)
                    .setInterpolator(new DecelerateInterpolator())
                    .start();
            if (webPageLoaded) {
                webView.evaluateJavascript("window.__onAppLockUnlocked && window.__onAppLockUnlocked();", null);
            }
        }
        if (appLockOverlay != null) {
            appLockOverlay.animate().cancel();
            if (appLockOverlay.getVisibility() == View.VISIBLE) {
                appLockOverlay.animate()
                        .alpha(0f)
                        .scaleX(1.03f)
                        .scaleY(1.03f)
                        .setDuration(200)
                        .setInterpolator(new DecelerateInterpolator())
                        .withEndAction(() -> {
                            if (!isAppLocked && appLockOverlay != null) {
                                appLockOverlay.setVisibility(View.GONE);
                                appLockOverlay.setAlpha(1f);
                                appLockOverlay.setScaleX(1f);
                                appLockOverlay.setScaleY(1f);
                            }
                        })
                        .start();
            } else {
                appLockOverlay.setVisibility(View.GONE);
            }
        }
        applyNativeTheme(getSavedNativeTheme());
        notifyExternalBackupIfPending();
    }

    private void triggerAutoUnlockPromptIfApplicable() {
        if (!isAppLocked || promptActive || appLockHelper == null) {
            return;
        }
        String mode = appLockHelper.getMode();
        if (AppLockHelper.MODE_FINGERPRINT.equals(mode)) {
            if (isBiometricAvailable()) {
                promptBiometricForUnlock();
            }
        } else if (AppLockHelper.MODE_SCREEN_LOCK.equals(mode)) {
            if (isDeviceSecure()) {
                promptScreenLockForUnlock();
            }
        } else if (AppLockHelper.MODE_PIN.equals(mode)
                && appLockHelper.isAllowBiometricWithPin()
                && isBiometricAvailable()
                && appLockHelper.getLockoutRemainingSeconds(System.currentTimeMillis()) == 0) {
            promptBiometricForUnlock();
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private void attachPinKeySpringEffect(View keyView) {
        if (keyView == null) {
            return;
        }
        keyView.setOnTouchListener((v, event) -> {
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    v.animate().cancel();
                    v.animate()
                            .scaleX(0.90f)
                            .scaleY(0.90f)
                            .setDuration(90)
                            .setInterpolator(new DecelerateInterpolator())
                            .start();
                    break;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    v.animate().cancel();
                    v.animate()
                            .scaleX(1f)
                            .scaleY(1f)
                            .setDuration(180)
                            .setInterpolator(new OvershootInterpolator(2.0f))
                            .start();
                    break;
            }
            return false;
        });
    }

    private void shakePinDots() {
        if (pinDotsContainer == null) {
            return;
        }
        ObjectAnimator shake = ObjectAnimator.ofFloat(
                pinDotsContainer,
                "translationX",
                0f, -18f, 18f, -14f, 14f, -8f, 8f, 0f
        );
        shake.setDuration(360);
        shake.setInterpolator(new DecelerateInterpolator());
        shake.start();
    }

    private void rebuildPinDots(int count) {
        if (pinDotsContainer == null) {
            return;
        }
        pinDotsContainer.removeAllViews();
        int sizePx = Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, 14f, getResources().getDisplayMetrics()));
        int marginPx = Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, 8f, getResources().getDisplayMetrics()));
        for (int i = 0; i < count; i++) {
            View dot = new View(this);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(sizePx, sizePx);
            lp.setMargins(marginPx, 0, marginPx, 0);
            dot.setLayoutParams(lp);
            dot.setBackgroundResource(R.drawable.bg_pin_dot_empty);
            dot.setTag("empty");
            pinDotsContainer.addView(dot);
        }
    }

    private void updatePinDots(boolean errorState) {
        if (pinDotsContainer == null) {
            return;
        }
        int total = pinDotsContainer.getChildCount();
        int filled = enteredPin.length();
        for (int i = 0; i < total; i++) {
            View dot = pinDotsContainer.getChildAt(i);
            String prevState = String.valueOf(dot.getTag());
            String nextState;
            if (errorState) {
                nextState = "error";
                dot.setBackgroundResource(R.drawable.bg_pin_dot_error);
            } else if (i < filled) {
                nextState = "filled";
                dot.setBackgroundResource(R.drawable.bg_pin_dot_filled);
                if (!"filled".equals(prevState)) {
                    dot.animate().cancel();
                    dot.setScaleX(0.65f);
                    dot.setScaleY(0.65f);
                    dot.animate()
                            .scaleX(1f)
                            .scaleY(1f)
                            .setDuration(200)
                            .setInterpolator(new OvershootInterpolator(2.6f))
                            .start();
                }
            } else {
                nextState = "empty";
                dot.setBackgroundResource(R.drawable.bg_pin_dot_empty);
                if ("filled".equals(prevState)) {
                    dot.animate().cancel();
                    dot.setScaleX(1.15f);
                    dot.setScaleY(1.15f);
                    dot.animate()
                            .scaleX(1f)
                            .scaleY(1f)
                            .setDuration(150)
                            .setInterpolator(new DecelerateInterpolator())
                            .start();
                }
            }
            dot.setTag(nextState);
        }
    }

    private void onPinDigitPressed(char digit, View keyView) {
        if (!isAppLocked || appLockHelper == null) {
            return;
        }
        keyView.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);

        int lockoutSec = appLockHelper.getLockoutRemainingSeconds(System.currentTimeMillis());
        if (lockoutSec > 0) {
            startLockoutCountdown();
            return;
        }

        int targetLen = appLockHelper.getPinLength();
        if (enteredPin.length() >= targetLen) {
            return;
        }
        enteredPin.append(digit);
        if (lockPinStatusText != null) {
            lockPinStatusText.setText("");
        }
        updatePinDots(false);

        if (enteredPin.length() == targetLen) {
            String candidate = enteredPin.toString();
            AppLockHelper.PinCheckResult result = appLockHelper.checkPin(candidate, System.currentTimeMillis());
            if (result.success) {
                unlockApp();
            } else {
                keyView.performHapticFeedback(
                        Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                                ? HapticFeedbackConstants.REJECT
                                : HapticFeedbackConstants.LONG_PRESS
                );
                updatePinDots(true);
                shakePinDots();
                enteredPin.setLength(0);
                if (lockPinStatusText != null) {
                    lockPinStatusText.setText(result.error);
                }
                if (result.lockoutRemainingSeconds > 0) {
                    startLockoutCountdown();
                }
                lockUiHandler.postDelayed(() -> {
                    if (isAppLocked && enteredPin.length() == 0) {
                        updatePinDots(false);
                    }
                }, 420);
            }
        }
    }

    private void startLockoutCountdown() {
        stopLockoutCountdown();
        lockoutCountdownRunnable = new Runnable() {
            @Override
            public void run() {
                if (!isAppLocked || appLockHelper == null) {
                    return;
                }
                int remaining = appLockHelper.getLockoutRemainingSeconds(System.currentTimeMillis());
                if (remaining > 0) {
                    if (lockPinStatusText != null) {
                        lockPinStatusText.setText("Too many attempts. Try again in " + remaining + "s");
                    }
                    lockUiHandler.postDelayed(this, 1000L);
                } else {
                    if (lockPinStatusText != null) {
                        lockPinStatusText.setText("");
                    }
                }
            }
        };
        lockUiHandler.post(lockoutCountdownRunnable);
    }

    private void stopLockoutCountdown() {
        if (lockoutCountdownRunnable != null) {
            lockUiHandler.removeCallbacks(lockoutCountdownRunnable);
            lockoutCountdownRunnable = null;
        }
    }

    private boolean isBiometricAvailable() {
        int res = BiometricManager.from(this).canAuthenticate(
                BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.BIOMETRIC_WEAK
        );
        return res == BiometricManager.BIOMETRIC_SUCCESS;
    }

    private String getBiometricStatusMessage() {
        int res = BiometricManager.from(this).canAuthenticate(
                BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.BIOMETRIC_WEAK
        );
        switch (res) {
            case BiometricManager.BIOMETRIC_SUCCESS:
                return "Fingerprint / biometric ready";
            case BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED:
                return "No fingerprint enrolled in Android Settings";
            case BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE:
                return "No biometric hardware on this device";
            case BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE:
                return "Biometric hardware temporarily unavailable";
            default:
                return "Biometric authentication unavailable";
        }
    }

    private boolean isDeviceSecure() {
        KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        return km != null && km.isDeviceSecure();
    }

    private void promptBiometricForUnlock() {
        if (!isBiometricAvailable()) {
            if (lockNativeStatusText != null) {
                lockNativeStatusText.setText(getBiometricStatusMessage());
            }
            return;
        }
        authenticateBiometric(
                "Unlock OpsDeck",
                "Use your fingerprint to unlock",
                new AuthActionCallback() {
                    @Override
                    public void onSuccess() {
                        appLockHelper.resetFailedAttempts();
                        unlockApp();
                    }

                    @Override
                    public void onFailure(String errorMessage, boolean cancelled) {
                        if (lockNativeStatusText != null && AppLockHelper.MODE_FINGERPRINT.equals(appLockHelper.getMode())) {
                            lockNativeStatusText.setText(cancelled ? "Authentication cancelled. Tap below to retry." : errorMessage);
                        } else if (lockPinStatusText != null && AppLockHelper.MODE_PIN.equals(appLockHelper.getMode()) && !cancelled) {
                            lockPinStatusText.setText(errorMessage);
                        }
                    }
                }
        );
    }

    private void promptScreenLockForUnlock() {
        if (!isDeviceSecure()) {
            if (lockNativeStatusText != null) {
                lockNativeStatusText.setText("Set a screen lock in Android Settings first");
            }
            return;
        }
        authenticateScreenLock(
                "Unlock OpsDeck",
                "Confirm your device screen lock",
                new AuthActionCallback() {
                    @Override
                    public void onSuccess() {
                        appLockHelper.resetFailedAttempts();
                        unlockApp();
                    }

                    @Override
                    public void onFailure(String errorMessage, boolean cancelled) {
                        if (lockNativeStatusText != null) {
                            lockNativeStatusText.setText(cancelled ? "Authentication cancelled. Tap below to retry." : errorMessage);
                        }
                    }
                }
        );
    }

    private void authenticateBiometric(String title, String subtitle, AuthActionCallback callback) {
        if (promptActive) {
            callback.onFailure("Authentication already in progress", false);
            return;
        }
        if (!isBiometricAvailable()) {
            callback.onFailure(getBiometricStatusMessage(), false);
            return;
        }
        promptActive = true;
        suppressBackgroundLock = true;
        BiometricPrompt biometricPrompt = new BiometricPrompt(
                this,
                ContextCompat.getMainExecutor(this),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                        super.onAuthenticationSucceeded(result);
                        promptActive = false;
                        suppressBackgroundLock = false;
                        lastBackgroundElapsedMs = 0L;
                        callback.onSuccess();
                    }

                    @Override
                    public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                        super.onAuthenticationError(errorCode, errString);
                        promptActive = false;
                        suppressBackgroundLock = false;
                        lastBackgroundElapsedMs = 0L;
                        boolean cancelled = (errorCode == BiometricPrompt.ERROR_USER_CANCELED
                                || errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON
                                || errorCode == BiometricPrompt.ERROR_CANCELED);
                        callback.onFailure(errString.toString(), cancelled);
                    }

                    @Override
                    public void onAuthenticationFailed() {
                        super.onAuthenticationFailed();
                    }
                }
        );

        BiometricPrompt.PromptInfo promptInfo = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setSubtitle(subtitle)
                .setNegativeButtonText("Cancel")
                .setAllowedAuthenticators(
                        BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.BIOMETRIC_WEAK
                )
                .build();

        try {
            biometricPrompt.authenticate(promptInfo);
        } catch (Exception e) {
            promptActive = false;
            suppressBackgroundLock = false;
            callback.onFailure(e.getMessage() != null ? e.getMessage() : "Unable to start biometric prompt", false);
        }
    }

    @SuppressWarnings("deprecation")
    private void authenticateScreenLock(String title, String subtitle, AuthActionCallback callback) {
        if (promptActive) {
            callback.onFailure("Authentication already in progress", false);
            return;
        }
        if (!isDeviceSecure()) {
            callback.onFailure("No device screen lock configured in Android Settings", false);
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                && BiometricManager.from(this).canAuthenticate(BiometricManager.Authenticators.DEVICE_CREDENTIAL)
                == BiometricManager.BIOMETRIC_SUCCESS) {
            promptActive = true;
            suppressBackgroundLock = true;
            BiometricPrompt biometricPrompt = new BiometricPrompt(
                    this,
                    ContextCompat.getMainExecutor(this),
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                            super.onAuthenticationSucceeded(result);
                            promptActive = false;
                            suppressBackgroundLock = false;
                            lastBackgroundElapsedMs = 0L;
                            callback.onSuccess();
                        }

                        @Override
                        public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                            super.onAuthenticationError(errorCode, errString);
                            promptActive = false;
                            suppressBackgroundLock = false;
                            lastBackgroundElapsedMs = 0L;
                            boolean cancelled = (errorCode == BiometricPrompt.ERROR_USER_CANCELED
                                    || errorCode == BiometricPrompt.ERROR_CANCELED);
                            callback.onFailure(errString.toString(), cancelled);
                        }
                    }
            );
            BiometricPrompt.PromptInfo promptInfo = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setSubtitle(subtitle)
                    .setAllowedAuthenticators(BiometricManager.Authenticators.DEVICE_CREDENTIAL)
                    .build();
            try {
                biometricPrompt.authenticate(promptInfo);
                return;
            } catch (Exception ignored) {
                promptActive = false;
                suppressBackgroundLock = false;
            }
        }

        KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        if (km == null) {
            callback.onFailure("Keyguard service unavailable", false);
            return;
        }
        Intent intent = km.createConfirmDeviceCredentialIntent(title, subtitle);
        if (intent == null) {
            callback.onFailure("Screen lock prompt unavailable on this device", false);
            return;
        }
        promptActive = true;
        suppressBackgroundLock = true;
        pendingScreenLockCallback = callback;
        try {
            screenLockLauncher.launch(intent);
        } catch (Exception e) {
            promptActive = false;
            suppressBackgroundLock = false;
            pendingScreenLockCallback = null;
            callback.onFailure(e.getMessage() != null ? e.getMessage() : "Unable to open screen lock", false);
        }
    }

    public class AppLockBridge {
        private boolean canModifySettings() {
            return !appLockHelper.isEnabled() || SystemClock.elapsedRealtime() <= settingsAuthValidUntilElapsed;
        }

        private void dispatchResult(String requestId, JSONObject payload) {
            if (webView == null) {
                return;
            }
            String safeId = JSONObject.quote(requestId != null ? requestId : "");
            String safeJson = JSONObject.quote(payload != null ? payload.toString() : "{}");
            String js = "window.__onAppLockResult && window.__onAppLockResult(" + safeId + ", " + safeJson + ");";
            webView.post(() -> webView.evaluateJavascript(js, null));
        }

        @JavascriptInterface
        public String getStatusJson() {
            JSONObject res = new JSONObject();
            try {
                res.put("enabled", appLockHelper.isEnabled());
                res.put("mode", appLockHelper.getMode());
                res.put("hasPin", appLockHelper.hasPin());
                res.put("pinLength", appLockHelper.getPinLength());
                res.put("allowBiometricWithPin", appLockHelper.isAllowBiometricWithPin());
                res.put("timeoutSeconds", appLockHelper.getTimeoutSeconds());
                res.put("biometricAvailable", isBiometricAvailable());
                res.put("biometricStatusText", getBiometricStatusMessage());
                res.put("deviceSecure", isDeviceSecure());
                res.put("deviceSecureStatusText", isDeviceSecure()
                        ? "Device screen lock configured"
                        : "Set a PIN, pattern, or password in Android Settings");
                res.put("lockoutRemainingSeconds", appLockHelper.getLockoutRemainingSeconds(System.currentTimeMillis()));
            } catch (Exception ignored) {
            }
            return res.toString();
        }

        @JavascriptInterface
        public String verifyPin(String pin) {
            JSONObject res = new JSONObject();
            try {
                AppLockHelper.PinCheckResult check = appLockHelper.checkPin(pin, System.currentTimeMillis());
                res.put("success", check.success);
                res.put("remainingAttempts", check.remainingAttempts);
                res.put("lockoutRemainingSeconds", check.lockoutRemainingSeconds);
                res.put("error", check.error);
                if (check.success) {
                    settingsAuthValidUntilElapsed = SystemClock.elapsedRealtime() + 60_000L;
                }
            } catch (Exception e) {
                try {
                    res.put("success", false);
                    res.put("error", "Verification failed");
                } catch (Exception ignored) {
                }
            }
            return res.toString();
        }

        @JavascriptInterface
        public void verifyCurrentLockAsync(String requestId) {
            runOnUiThread(() -> {
                String mode = appLockHelper.getMode();
                AuthActionCallback cb = new AuthActionCallback() {
                    @Override
                    public void onSuccess() {
                        settingsAuthValidUntilElapsed = SystemClock.elapsedRealtime() + 60_000L;
                        JSONObject res = new JSONObject();
                        try {
                            res.put("success", true);
                        } catch (Exception ignored) {
                        }
                        dispatchResult(requestId, res);
                    }

                    @Override
                    public void onFailure(String errorMessage, boolean cancelled) {
                        JSONObject res = new JSONObject();
                        try {
                            res.put("success", false);
                            res.put("cancelled", cancelled);
                            res.put("error", errorMessage);
                        } catch (Exception ignored) {
                        }
                        dispatchResult(requestId, res);
                    }
                };

                if (AppLockHelper.MODE_SCREEN_LOCK.equals(mode)) {
                    authenticateScreenLock("Verify Screen Lock", "Confirm your screen lock to change App Lock settings", cb);
                } else {
                    authenticateBiometric("Verify Fingerprint", "Confirm your fingerprint to change App Lock settings", cb);
                }
            });
        }

        @JavascriptInterface
        public String setPinAndEnable(String pin, boolean allowBiometricWithPin, int timeoutSeconds) {
            JSONObject res = new JSONObject();
            try {
                if (!canModifySettings()) {
                    res.put("success", false);
                    res.put("error", "Please verify your current lock first");
                    return res.toString();
                }
                if (!AppLockHelper.isValidPinFormat(pin)) {
                    res.put("success", false);
                    res.put("error", "PIN must be 4 to 8 digits");
                    return res.toString();
                }
                appLockHelper.setPin(pin);
                appLockHelper.setAllowBiometricWithPin(allowBiometricWithPin && isBiometricAvailable());
                appLockHelper.enableWithMode(AppLockHelper.MODE_PIN, timeoutSeconds);
                settingsAuthValidUntilElapsed = 0L;
                runOnUiThread(MainActivity.this::updateSecureWindowFlag);
                res.put("success", true);
            } catch (Exception e) {
                try {
                    res.put("success", false);
                    res.put("error", e.getMessage() != null ? e.getMessage() : "Failed to save PIN");
                } catch (Exception ignored) {
                }
            }
            return res.toString();
        }

        @JavascriptInterface
        public void enableBiometricLockAsync(String requestId, int timeoutSeconds) {
            runOnUiThread(() -> {
                if (!canModifySettings()) {
                    JSONObject res = new JSONObject();
                    try {
                        res.put("success", false);
                        res.put("error", "Please verify your current lock first");
                    } catch (Exception ignored) {
                    }
                    dispatchResult(requestId, res);
                    return;
                }
                authenticateBiometric(
                        "Enable Fingerprint Lock",
                        "Verify your fingerprint to protect OpsDeck",
                        new AuthActionCallback() {
                            @Override
                            public void onSuccess() {
                                appLockHelper.enableWithMode(AppLockHelper.MODE_FINGERPRINT, timeoutSeconds);
                                settingsAuthValidUntilElapsed = 0L;
                                updateSecureWindowFlag();
                                JSONObject res = new JSONObject();
                                try {
                                    res.put("success", true);
                                } catch (Exception ignored) {
                                }
                                dispatchResult(requestId, res);
                            }

                            @Override
                            public void onFailure(String errorMessage, boolean cancelled) {
                                JSONObject res = new JSONObject();
                                try {
                                    res.put("success", false);
                                    res.put("cancelled", cancelled);
                                    res.put("error", errorMessage);
                                } catch (Exception ignored) {
                                }
                                dispatchResult(requestId, res);
                            }
                        }
                );
            });
        }

        @JavascriptInterface
        public void enableScreenLockAsync(String requestId, int timeoutSeconds) {
            runOnUiThread(() -> {
                if (!canModifySettings()) {
                    JSONObject res = new JSONObject();
                    try {
                        res.put("success", false);
                        res.put("error", "Please verify your current lock first");
                    } catch (Exception ignored) {
                    }
                    dispatchResult(requestId, res);
                    return;
                }
                authenticateScreenLock(
                        "Enable Screen Lock",
                        "Confirm your device screen lock to protect OpsDeck",
                        new AuthActionCallback() {
                            @Override
                            public void onSuccess() {
                                appLockHelper.enableWithMode(AppLockHelper.MODE_SCREEN_LOCK, timeoutSeconds);
                                settingsAuthValidUntilElapsed = 0L;
                                updateSecureWindowFlag();
                                JSONObject res = new JSONObject();
                                try {
                                    res.put("success", true);
                                } catch (Exception ignored) {
                                }
                                dispatchResult(requestId, res);
                            }

                            @Override
                            public void onFailure(String errorMessage, boolean cancelled) {
                                JSONObject res = new JSONObject();
                                try {
                                    res.put("success", false);
                                    res.put("cancelled", cancelled);
                                    res.put("error", errorMessage);
                                } catch (Exception ignored) {
                                }
                                dispatchResult(requestId, res);
                            }
                        }
                );
            });
        }

        @JavascriptInterface
        public String disableLock() {
            JSONObject res = new JSONObject();
            try {
                if (!canModifySettings()) {
                    res.put("success", false);
                    res.put("error", "Please verify your current lock first");
                    return res.toString();
                }
                appLockHelper.disable();
                settingsAuthValidUntilElapsed = 0L;
                runOnUiThread(MainActivity.this::updateSecureWindowFlag);
                res.put("success", true);
            } catch (Exception e) {
                try {
                    res.put("success", false);
                    res.put("error", "Failed to disable App Lock");
                } catch (Exception ignored) {
                }
            }
            return res.toString();
        }

        @JavascriptInterface
        public String setTimeoutSeconds(int timeoutSeconds) {
            appLockHelper.setTimeoutSeconds(timeoutSeconds);
            JSONObject res = new JSONObject();
            try {
                res.put("success", true);
                res.put("timeoutSeconds", appLockHelper.getTimeoutSeconds());
            } catch (Exception ignored) {
            }
            return res.toString();
        }

        @JavascriptInterface
        public String setAllowBiometricWithPin(boolean allow) {
            boolean effective = allow && isBiometricAvailable();
            appLockHelper.setAllowBiometricWithPin(effective);
            JSONObject res = new JSONObject();
            try {
                res.put("success", true);
                res.put("allowBiometricWithPin", effective);
            } catch (Exception ignored) {
            }
            return res.toString();
        }

        @JavascriptInterface
        public void lockNow() {
            runOnUiThread(() -> {
                if (appLockHelper.isEnabled()) {
                    lockApp(true);
                }
            });
        }
    }

    public interface LockStateProvider {
        boolean isLocked();
    }

    public static class SSHBridge {
        private static final int CONNECT_TIMEOUT_MS = 15000;
        private static final int SOCKET_TIMEOUT_MS = 20000;
        private static final int COMMAND_TIMEOUT_MS = 30000;
        private static final int SERVER_ALIVE_INTERVAL_MS = 15000;

        private final WebView webView;
        private final LockStateProvider lockStateProvider;
        private final ExecutorService executor = Executors.newCachedThreadPool();
        private final Object sessionLock = new Object();
        private Session session;

        public SSHBridge() {
            this(null, null);
        }

        public SSHBridge(WebView webView) {
            this(webView, null);
        }

        public SSHBridge(WebView webView, LockStateProvider lockStateProvider) {
            this.webView = webView;
            this.lockStateProvider = lockStateProvider;
        }

        private boolean isLocked() {
            return lockStateProvider != null && lockStateProvider.isLocked();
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

        @JavascriptInterface
        public void execCommandWithTimeoutAsync(String requestId, String command, int timeoutMs) {
            executor.submit(() -> {
                String json = execCommandWithTimeout(command, timeoutMs);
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
            if (isLocked()) {
                return errorJson("App is locked");
            }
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
            return execCommandWithTimeout(command, COMMAND_TIMEOUT_MS);
        }

        @JavascriptInterface
        public String execCommandWithTimeout(String command, int timeoutMs) {
            int effectiveTimeoutMs = Math.max(1000, Math.min(600000, timeoutMs > 0 ? timeoutMs : COMMAND_TIMEOUT_MS));
            JSONObject res = new JSONObject();
            ChannelExec channel = null;
            try {
                if (isLocked()) {
                    res.put("success", false);
                    res.put("error", "App is locked");
                    res.put("exitCode", 1);
                    return res.toString();
                }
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
                    if (System.currentTimeMillis() - startTime > effectiveTimeoutMs) {
                        timedOut = true;
                        int timeoutSec = Math.max(1, Math.round(effectiveTimeoutMs / 1000f));
                        stderrBuffer.write(("\n[Command timed out after " + timeoutSec + "s]").getBytes(StandardCharsets.UTF_8));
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
            String lowerMsg = rawMsg.toLowerCase(Locale.ROOT);
            if (cause instanceof SocketTimeoutException || lowerMsg.contains("timeout") || lowerMsg.contains("timed out")) {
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

    /**
     * AI Q&A and optional executable SSH command bridge (gated by explicit mode toggle + app lock).
     */
    public static class AiChatBridge {
        private final AiChatHelper helper;
        private final WebView webView;
        private final LockStateProvider lockStateProvider;
        private final ExecutorService executor = Executors.newCachedThreadPool();

        public AiChatBridge(Context context, WebView webView, LockStateProvider lockStateProvider) {
            this(context, webView, lockStateProvider, null);
        }

        public AiChatBridge(Context context, WebView webView, LockStateProvider lockStateProvider, SSHBridge sshBridge) {
            AiChatHelper.CommandExecutor cmdExecutor = sshBridge != null ? sshBridge::execCommand : null;
            this.helper = new AiChatHelper(context, cmdExecutor);
            this.webView = webView;
            this.lockStateProvider = lockStateProvider;
        }

        private boolean isLocked() {
            return lockStateProvider != null && lockStateProvider.isLocked();
        }

        private void dispatchAsyncResult(String requestId, String jsonPayload) {
            if (webView == null) {
                return;
            }
            String safeId = JSONObject.quote(requestId != null ? requestId : "");
            String safePayload = JSONObject.quote(jsonPayload != null ? jsonPayload : "{}");
            String js = "window.__onAiChatResult && window.__onAiChatResult(" + safeId + ", " + safePayload + ");";
            webView.post(() -> webView.evaluateJavascript(js, null));
        }

        @JavascriptInterface
        public String getConfigJson() {
            if (isLocked()) {
                return "{\"success\":false,\"error\":\"App is locked\"}";
            }
            return helper.getConfigJson();
        }

        @JavascriptInterface
        public String saveConfigJson(String configJson) {
            if (isLocked()) {
                return "{\"success\":false,\"error\":\"App is locked\"}";
            }
            return helper.saveConfigFromJson(configJson);
        }

        @JavascriptInterface
        public String clearApiKey(String provider) {
            if (isLocked()) {
                return "{\"success\":false,\"error\":\"App is locked\"}";
            }
            helper.clearApiKey(provider);
            return helper.getConfigJson();
        }

        @JavascriptInterface
        public String estimateContextJson(String historyJson, String serverContext, String draftQuestion, String modeOverride) {
            if (isLocked()) {
                return "{\"success\":false,\"error\":\"App is locked\"}";
            }
            return helper.estimateContextJson(historyJson, serverContext, draftQuestion, modeOverride);
        }

        @JavascriptInterface
        public void testKeyAsync(String requestId, String provider, String apiKey) {
            executor.submit(() -> {
                String json = isLocked()
                        ? "{\"success\":false,\"error\":\"App is locked\"}"
                        : helper.testApiKey(provider, apiKey);
                dispatchAsyncResult(requestId, json);
            });
        }

        @JavascriptInterface
        public void askAsync(String requestId, String question, String historyJson, String serverContext) {
            askWithModeAsync(requestId, question, historyJson, serverContext, null);
        }

        @JavascriptInterface
        public void askWithModeAsync(String requestId, String question, String historyJson, String serverContext, String mode) {
            executor.submit(() -> {
                String json = isLocked()
                        ? "{\"success\":false,\"error\":\"App is locked\"}"
                        : helper.askServerQuestion(question, historyJson, serverContext, mode);
                dispatchAsyncResult(requestId, json);
            });
        }

        public void shutdown() {
            executor.shutdownNow();
        }
    }
}

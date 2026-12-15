package com.spacetotech.serverctl;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Stores AI chatbot provider/model settings and per-provider API keys locally,
 * builds strictly read-only server Q&A prompts, and calls Gemini, OpenAI (ChatGPT),
 * or Anthropic (Claude) HTTPS APIs directly with zero server command execution capability.
 */
public class AiChatHelper {

    public static final String PREFS_NAME = "opsdeck_ai_chat_prefs";

    public static final String PROVIDER_GEMINI = "gemini";
    public static final String PROVIDER_OPENAI = "openai";
    public static final String PROVIDER_CLAUDE = "claude";

    public static final String DEFAULT_MODEL_GEMINI = "gemini-2.5-flash";
    public static final String DEFAULT_MODEL_OPENAI = "gpt-4o-mini";
    public static final String DEFAULT_MODEL_CLAUDE = "claude-sonnet-4-20250514";

    private static final String DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com";
    private static final String DEFAULT_OPENAI_BASE_URL = "https://api.openai.com";
    private static final String DEFAULT_CLAUDE_BASE_URL = "https://api.anthropic.com";

    private static final String KEY_ACTIVE_PROVIDER = "active_provider";
    private static final String KEY_MODEL_PREFIX = "model_";
    private static final String KEY_API_KEY_PREFIX = "api_key_";

    private static final int CONNECT_TIMEOUT_MS = 15_000;
    private static final int READ_TIMEOUT_MS = 45_000;
    private static final int MAX_HISTORY_MESSAGES = 20;
    private static final int MAX_CONTEXT_CHARS = 14_000;
    private static final int MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

    public interface KeyValueStore {
        String getString(String key, String defValue);
        void putString(String key, String value);
        void remove(String key);
    }

    public static class ChatMessage {
        public final String role;
        public final String content;

        public ChatMessage(String role, String content) {
            this.role = role;
            this.content = content;
        }
    }

    private final KeyValueStore store;
    private final String geminiBaseUrl;
    private final String openAiBaseUrl;
    private final String claudeBaseUrl;

    public AiChatHelper(Context context) {
        this(
                new SharedPrefsStore(context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)),
                DEFAULT_GEMINI_BASE_URL,
                DEFAULT_OPENAI_BASE_URL,
                DEFAULT_CLAUDE_BASE_URL
        );
    }

    AiChatHelper(KeyValueStore store) {
        this(store, DEFAULT_GEMINI_BASE_URL, DEFAULT_OPENAI_BASE_URL, DEFAULT_CLAUDE_BASE_URL);
    }

    AiChatHelper(KeyValueStore store, String geminiBaseUrl, String openAiBaseUrl, String claudeBaseUrl) {
        this.store = store;
        this.geminiBaseUrl = stripTrailingSlash(geminiBaseUrl);
        this.openAiBaseUrl = stripTrailingSlash(openAiBaseUrl);
        this.claudeBaseUrl = stripTrailingSlash(claudeBaseUrl);
    }

    private static class SharedPrefsStore implements KeyValueStore {
        private final SharedPreferences prefs;

        SharedPrefsStore(SharedPreferences prefs) {
            this.prefs = prefs;
        }

        @Override
        public String getString(String key, String defValue) {
            return prefs.getString(key, defValue);
        }

        @Override
        public void putString(String key, String value) {
            prefs.edit().putString(key, value).apply();
        }

        @Override
        public void remove(String key) {
            prefs.edit().remove(key).apply();
        }
    }

    public static String normalizeProvider(String raw) {
        if (raw == null) {
            return PROVIDER_GEMINI;
        }
        String v = raw.trim().toLowerCase(Locale.ROOT);
        if ("chatgpt".equals(v) || "openai".equals(v)) {
            return PROVIDER_OPENAI;
        }
        if ("claude".equals(v) || "anthropic".equals(v)) {
            return PROVIDER_CLAUDE;
        }
        if ("gemini".equals(v) || "google".equals(v)) {
            return PROVIDER_GEMINI;
        }
        return PROVIDER_GEMINI;
    }

    public static String defaultModelForProvider(String provider) {
        String norm = normalizeProvider(provider);
        if (PROVIDER_OPENAI.equals(norm)) {
            return DEFAULT_MODEL_OPENAI;
        }
        if (PROVIDER_CLAUDE.equals(norm)) {
            return DEFAULT_MODEL_CLAUDE;
        }
        return DEFAULT_MODEL_GEMINI;
    }

    public static String providerDisplayName(String provider) {
        String norm = normalizeProvider(provider);
        if (PROVIDER_OPENAI.equals(norm)) {
            return "ChatGPT (OpenAI)";
        }
        if (PROVIDER_CLAUDE.equals(norm)) {
            return "Claude (Anthropic)";
        }
        return "Gemini (Google)";
    }

    public String getActiveProvider() {
        return normalizeProvider(store.getString(KEY_ACTIVE_PROVIDER, PROVIDER_GEMINI));
    }

    public void setActiveProvider(String provider) {
        store.putString(KEY_ACTIVE_PROVIDER, normalizeProvider(provider));
    }

    public String getModel(String provider) {
        String norm = normalizeProvider(provider);
        String saved = store.getString(KEY_MODEL_PREFIX + norm, "");
        if (saved == null || saved.trim().isEmpty()) {
            return defaultModelForProvider(norm);
        }
        return saved.trim();
    }

    public void setModel(String provider, String model) {
        String norm = normalizeProvider(provider);
        String clean = model != null ? model.trim() : "";
        if (clean.isEmpty()) {
            clean = defaultModelForProvider(norm);
        }
        store.putString(KEY_MODEL_PREFIX + norm, clean);
    }

    public String getApiKey(String provider) {
        String norm = normalizeProvider(provider);
        String val = store.getString(KEY_API_KEY_PREFIX + norm, "");
        return val != null ? val.trim() : "";
    }

    public void setApiKey(String provider, String apiKey) {
        String norm = normalizeProvider(provider);
        String clean = apiKey != null ? apiKey.trim() : "";
        if (clean.isEmpty()) {
            store.remove(KEY_API_KEY_PREFIX + norm);
        } else {
            store.putString(KEY_API_KEY_PREFIX + norm, clean);
        }
    }

    public void clearApiKey(String provider) {
        String norm = normalizeProvider(provider);
        store.remove(KEY_API_KEY_PREFIX + norm);
    }

    public boolean hasApiKey(String provider) {
        return !getApiKey(provider).isEmpty();
    }

    public static String maskApiKey(String apiKey) {
        if (apiKey == null) {
            return "";
        }
        String trimmed = apiKey.trim();
        if (trimmed.isEmpty()) {
            return "";
        }
        if (trimmed.length() <= 8) {
            return "••••••••";
        }
        return trimmed.substring(0, 4) + "••••••" + trimmed.substring(trimmed.length() - 4);
    }

    /**
     * Returns non-secret configuration JSON for UI rendering (never returns raw API keys).
     */
    public String getConfigJson() {
        JSONObject root = new JSONObject();
        try {
            String active = getActiveProvider();
            root.put("success", true);
            root.put("activeProvider", active);
            root.put("activeModel", getModel(active));
            root.put("hasActiveKey", hasApiKey(active));

            JSONObject providers = new JSONObject();
            String[] ids = {PROVIDER_GEMINI, PROVIDER_OPENAI, PROVIDER_CLAUDE};
            for (String id : ids) {
                String key = getApiKey(id);
                JSONObject pObj = new JSONObject();
                pObj.put("id", id);
                pObj.put("label", providerDisplayName(id));
                pObj.put("model", getModel(id));
                pObj.put("defaultModel", defaultModelForProvider(id));
                pObj.put("hasKey", !key.isEmpty());
                pObj.put("maskedKey", maskApiKey(key));
                providers.put(id, pObj);
            }
            root.put("providers", providers);
        } catch (Exception e) {
            return errorJson("Failed to load AI settings");
        }
        return root.toString();
    }

    public String saveConfigFromJson(String jsonInput) {
        try {
            JSONObject input = new JSONObject(jsonInput != null ? jsonInput : "{}");
            String provider = normalizeProvider(input.optString("provider", getActiveProvider()));
            setActiveProvider(provider);

            if (input.has("model")) {
                setModel(provider, input.optString("model", ""));
            }
            if (input.optBoolean("clearKey", false)) {
                clearApiKey(provider);
            } else if (input.has("apiKey")) {
                String newKey = input.optString("apiKey", "").trim();
                if (!newKey.isEmpty()) {
                    setApiKey(provider, newKey);
                }
            }
            return getConfigJson();
        } catch (Exception e) {
            return errorJson("Invalid AI settings payload");
        }
    }

    public static String buildReadOnlySystemPrompt(String serverContext) {
        String safeContext = serverContext != null ? serverContext.trim() : "";
        if (safeContext.length() > MAX_CONTEXT_CHARS) {
            safeContext = safeContext.substring(0, MAX_CONTEXT_CHARS) + "\n...[snapshot truncated]";
        }
        if (safeContext.isEmpty()) {
            safeContext = "No SSH server is currently connected. Answer general server administration questions or guide the user to connect to a server.";
        }
        return "You are OpsDeck Server Assistant, a strictly read-only informational AI chatbot inside an SSH server monitoring app.\n\n"
                + "STRICT SAFETY & EXECUTION RULES:\n"
                + "1. You CANNOT execute any commands, scripts, API requests, file edits, restarts, or actions on the server. You have ZERO tools and ZERO execution capabilities.\n"
                + "2. You ONLY answer questions, explain diagnostics, and summarize information about this server using the read-only snapshot below and general server knowledge.\n"
                + "3. If the user asks you to run, execute, restart, stop, delete, edit, or modify anything on the server, clearly state that you are a read-only assistant and nothing can be executed from this chat.\n"
                + "4. Never claim that you ran a command or modified the server. Only report live metrics, processes, ports, sites, logs, or files present in the snapshot below; if information is missing, state that it is not in the current snapshot.\n\n"
                + "PROBLEM UNDERSTANDING & CROSS-QUESTIONING:\n"
                + "5. Understand the current problem statement first: inspect the user's question alongside their current screen/log focus, active warnings, and live server snapshot before answering.\n"
                + "6. Briefly confirm what the current server state shows relevant to their problem (e.g., high resource usage, errored/restarting PM2 apps, exited containers, Nginx state, or recent log errors).\n"
                + "7. Cross-question when needed: if the problem statement is vague, incomplete, or has multiple possible causes (e.g., \"site is down\", \"app is slow\", \"getting an error\"), ask 1-3 short, specific clarifying cross-questions grounded in the current snapshot so you can narrow down the root cause across turns.\n"
                + "8. Support multi-turn follow-up cross-questions: build on earlier turns and updated server snapshots as the user answers or asks deeper questions.\n"
                + "9. Keep responses concise, structured, and easy to read on mobile.\n"
                + "10. When helpful, end with up to 3 short follow-up cross-questions or quick replies the user might tap next, formatted strictly at the very end as:\n"
                + "[CROSS_QUESTIONS]\n"
                + "- Short question or reply 1\n"
                + "- Short question or reply 2\n\n"
                + "--- READ-ONLY SERVER SNAPSHOT ---\n"
                + safeContext;
    }

    public static List<ChatMessage> parseHistoryJson(String historyJson, String latestQuestion) {
        List<ChatMessage> list = new ArrayList<>();
        if (historyJson != null && !historyJson.trim().isEmpty()) {
            try {
                JSONArray arr = new JSONArray(historyJson);
                int start = Math.max(0, arr.length() - MAX_HISTORY_MESSAGES);
                for (int i = start; i < arr.length(); i++) {
                    JSONObject item = arr.optJSONObject(i);
                    if (item == null) {
                        continue;
                    }
                    String role = item.optString("role", "").trim().toLowerCase(Locale.ROOT);
                    String content = item.optString("content", "").trim();
                    if (content.isEmpty()) {
                        continue;
                    }
                    if ("user".equals(role) || "assistant".equals(role) || "model".equals(role)) {
                        String normRole = "user".equals(role) ? "user" : "assistant";
                        if (!list.isEmpty() && list.get(list.size() - 1).role.equals(normRole)) {
                            ChatMessage prev = list.remove(list.size() - 1);
                            list.add(new ChatMessage(normRole, prev.content + "\n\n" + content));
                        } else {
                            list.add(new ChatMessage(normRole, content));
                        }
                    }
                }
            } catch (Exception ignored) {
            }
        }
        String cleanQuestion = latestQuestion != null ? latestQuestion.trim() : "";
        if (!cleanQuestion.isEmpty()) {
            if (!list.isEmpty() && "user".equals(list.get(list.size() - 1).role)) {
                ChatMessage prev = list.get(list.size() - 1);
                if (!cleanQuestion.equals(prev.content)) {
                    list.set(list.size() - 1, new ChatMessage("user", prev.content + "\n\n" + cleanQuestion));
                }
            } else {
                list.add(new ChatMessage("user", cleanQuestion));
            }
        }
        while (!list.isEmpty() && !"user".equals(list.get(0).role)) {
            list.remove(0);
        }
        return list;
    }

    static JSONObject buildGeminiRequestBody(String systemPrompt, List<ChatMessage> messages) throws Exception {
        JSONObject root = new JSONObject();

        JSONObject sysInst = new JSONObject();
        JSONArray sysParts = new JSONArray();
        sysParts.put(new JSONObject().put("text", systemPrompt));
        sysInst.put("parts", sysParts);
        root.put("systemInstruction", sysInst);

        JSONArray contents = new JSONArray();
        for (ChatMessage msg : messages) {
            JSONObject entry = new JSONObject();
            entry.put("role", "user".equals(msg.role) ? "user" : "model");
            JSONArray parts = new JSONArray();
            parts.put(new JSONObject().put("text", msg.content));
            entry.put("parts", parts);
            contents.put(entry);
        }
        root.put("contents", contents);

        JSONObject genConfig = new JSONObject();
        genConfig.put("temperature", 0.3);
        genConfig.put("maxOutputTokens", 1536);
        root.put("generationConfig", genConfig);

        return root;
    }

    static JSONObject buildOpenAiRequestBody(String model, String systemPrompt, List<ChatMessage> messages) throws Exception {
        JSONObject root = new JSONObject();
        root.put("model", model);

        JSONArray msgArr = new JSONArray();
        msgArr.put(new JSONObject().put("role", "system").put("content", systemPrompt));
        for (ChatMessage msg : messages) {
            msgArr.put(new JSONObject()
                    .put("role", "user".equals(msg.role) ? "user" : "assistant")
                    .put("content", msg.content));
        }
        root.put("messages", msgArr);
        root.put("max_completion_tokens", 1536);

        if (!isReasoningOpenAiModel(model)) {
            root.put("temperature", 0.3);
        }
        return root;
    }

    static JSONObject buildClaudeRequestBody(String model, String systemPrompt, List<ChatMessage> messages) throws Exception {
        JSONObject root = new JSONObject();
        root.put("model", model);
        root.put("max_tokens", 1536);
        root.put("temperature", 0.3);
        root.put("system", systemPrompt);

        JSONArray msgArr = new JSONArray();
        for (ChatMessage msg : messages) {
            msgArr.put(new JSONObject()
                    .put("role", "user".equals(msg.role) ? "user" : "assistant")
                    .put("content", msg.content));
        }
        root.put("messages", msgArr);
        return root;
    }

    private static boolean isReasoningOpenAiModel(String model) {
        if (model == null) {
            return false;
        }
        String lower = model.trim().toLowerCase(Locale.ROOT);
        return lower.startsWith("o1") || lower.startsWith("o3") || lower.startsWith("o4") || lower.startsWith("gpt-5");
    }

    static String parseGeminiResponseText(String rawJson) throws Exception {
        JSONObject root = new JSONObject(rawJson);
        JSONArray candidates = root.optJSONArray("candidates");
        if (candidates == null || candidates.length() == 0) {
            JSONObject feedback = root.optJSONObject("promptFeedback");
            if (feedback != null && feedback.has("blockReason")) {
                throw new IllegalStateException("Gemini blocked the prompt: " + feedback.optString("blockReason"));
            }
            throw new IllegalStateException("Gemini returned an empty response.");
        }
        JSONObject first = candidates.optJSONObject(0);
        if (first == null) {
            throw new IllegalStateException("Gemini returned an invalid candidate.");
        }
        JSONObject content = first.optJSONObject("content");
        JSONArray parts = content != null ? content.optJSONArray("parts") : null;
        if (parts == null || parts.length() == 0) {
            String finishReason = first.optString("finishReason", "");
            if (!finishReason.isEmpty()) {
                throw new IllegalStateException("Gemini stopped without text (" + finishReason + ").");
            }
            throw new IllegalStateException("Gemini returned no message parts.");
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < parts.length(); i++) {
            JSONObject part = parts.optJSONObject(i);
            if (part == null || part.optBoolean("thought", false)) {
                continue;
            }
            String text = part.optString("text", "");
            if (!text.isEmpty()) {
                if (sb.length() > 0) {
                    sb.append('\n');
                }
                sb.append(text);
            }
        }
        String result = sb.toString().trim();
        if (result.isEmpty()) {
            throw new IllegalStateException("Gemini returned blank text.");
        }
        return result;
    }

    static String parseOpenAiResponseText(String rawJson) throws Exception {
        JSONObject root = new JSONObject(rawJson);
        JSONArray choices = root.optJSONArray("choices");
        if (choices == null || choices.length() == 0) {
            throw new IllegalStateException("ChatGPT returned no response choices.");
        }
        JSONObject first = choices.optJSONObject(0);
        JSONObject message = first != null ? first.optJSONObject("message") : null;
        if (message == null) {
            throw new IllegalStateException("ChatGPT returned an empty message.");
        }
        Object contentObj = message.opt("content");
        if (contentObj instanceof String) {
            String text = ((String) contentObj).trim();
            if (!text.isEmpty()) {
                return text;
            }
        } else if (contentObj instanceof JSONArray) {
            JSONArray arr = (JSONArray) contentObj;
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject block = arr.optJSONObject(i);
                if (block != null && "text".equals(block.optString("type"))) {
                    String text = block.optString("text", "");
                    if (!text.isEmpty()) {
                        if (sb.length() > 0) {
                            sb.append('\n');
                        }
                        sb.append(text);
                    }
                }
            }
            String result = sb.toString().trim();
            if (!result.isEmpty()) {
                return result;
            }
        }
        String refusal = message.optString("refusal", "").trim();
        if (!refusal.isEmpty()) {
            return refusal;
        }
        throw new IllegalStateException("ChatGPT returned blank text.");
    }

    static String parseClaudeResponseText(String rawJson) throws Exception {
        JSONObject root = new JSONObject(rawJson);
        JSONArray content = root.optJSONArray("content");
        if (content == null || content.length() == 0) {
            throw new IllegalStateException("Claude returned an empty response.");
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < content.length(); i++) {
            JSONObject block = content.optJSONObject(i);
            if (block != null && "text".equals(block.optString("type"))) {
                String text = block.optString("text", "");
                if (!text.isEmpty()) {
                    if (sb.length() > 0) {
                        sb.append('\n');
                    }
                    sb.append(text);
                }
            }
        }
        String result = sb.toString().trim();
        if (result.isEmpty()) {
            throw new IllegalStateException("Claude returned blank text.");
        }
        return result;
    }

    static String extractApiErrorMessage(int statusCode, String rawBody, String providerName) {
        if (rawBody != null && !rawBody.trim().isEmpty()) {
            try {
                JSONObject json = new JSONObject(rawBody);
                JSONObject errObj = json.optJSONObject("error");
                if (errObj != null) {
                    String msg = errObj.optString("message", "").trim();
                    if (!msg.isEmpty()) {
                        return providerName + " error (" + statusCode + "): " + msg;
                    }
                }
                String directMsg = json.optString("message", "").trim();
                if (!directMsg.isEmpty()) {
                    return providerName + " error (" + statusCode + "): " + directMsg;
                }
            } catch (Exception ignored) {
            }
        }
        if (statusCode == 401 || statusCode == 403) {
            return providerName + " rejected the API key (HTTP " + statusCode + "). Check your key in Settings.";
        }
        if (statusCode == 429) {
            return providerName + " rate limit or quota exceeded (HTTP 429).";
        }
        return providerName + " request failed with HTTP " + statusCode + ".";
    }

    /**
     * Sends a strictly read-only Q&A request to the currently configured AI provider.
     */
    public String askServerQuestion(String question, String historyJson, String serverContext) {
        String cleanQuestion = question != null ? question.trim() : "";
        if (cleanQuestion.isEmpty()) {
            return errorJson("Please enter a question about your server.");
        }

        String provider = getActiveProvider();
        String model = getModel(provider);
        String apiKey = getApiKey(provider);
        String label = providerDisplayName(provider);

        if (apiKey.isEmpty()) {
            return errorJson("No API key configured for " + label + ". Add your key in Settings → AI Chatbot & Model.");
        }

        List<ChatMessage> messages = parseHistoryJson(historyJson, cleanQuestion);
        if (messages.isEmpty()) {
            return errorJson("Please enter a question about your server.");
        }

        String systemPrompt = buildReadOnlySystemPrompt(serverContext);

        try {
            String url;
            Map<String, String> headers = new LinkedHashMap<>();
            headers.put("Content-Type", "application/json; charset=utf-8");
            JSONObject body;

            if (PROVIDER_OPENAI.equals(provider)) {
                url = openAiBaseUrl + "/v1/chat/completions";
                headers.put("Authorization", "Bearer " + apiKey);
                body = buildOpenAiRequestBody(model, systemPrompt, messages);
            } else if (PROVIDER_CLAUDE.equals(provider)) {
                url = claudeBaseUrl + "/v1/messages";
                headers.put("x-api-key", apiKey);
                headers.put("anthropic-version", "2023-06-01");
                body = buildClaudeRequestBody(model, systemPrompt, messages);
            } else {
                String encodedModel = URLEncoder.encode(model, StandardCharsets.UTF_8.name()).replace("+", "%20");
                url = geminiBaseUrl + "/v1beta/models/" + encodedModel + ":generateContent";
                headers.put("x-goog-api-key", apiKey);
                body = buildGeminiRequestBody(systemPrompt, messages);
            }

            HttpResult httpRes = executeHttp("POST", url, headers, body.toString());
            if (httpRes.statusCode < 200 || httpRes.statusCode >= 300) {
                return errorJson(extractApiErrorMessage(httpRes.statusCode, httpRes.body, label));
            }

            String rawReply;
            if (PROVIDER_OPENAI.equals(provider)) {
                rawReply = parseOpenAiResponseText(httpRes.body);
            } else if (PROVIDER_CLAUDE.equals(provider)) {
                rawReply = parseClaudeResponseText(httpRes.body);
            } else {
                rawReply = parseGeminiResponseText(httpRes.body);
            }

            ParsedReply parsedReply = extractCrossQuestions(rawReply);

            JSONObject ok = new JSONObject();
            ok.put("success", true);
            ok.put("provider", provider);
            ok.put("providerLabel", label);
            ok.put("model", model);
            ok.put("reply", parsedReply.cleanText);
            JSONArray followUpsArr = new JSONArray();
            for (String fq : parsedReply.followUps) {
                followUpsArr.put(fq);
            }
            ok.put("followUps", followUpsArr);
            return ok.toString();
        } catch (Exception e) {
            String msg = e.getMessage() != null ? e.getMessage() : e.toString();
            return errorJson(label + " request failed: " + msg);
        }
    }

    /**
     * Tests an API key directly against the provider's models endpoint (no server interaction).
     */
    public String testApiKey(String providerRaw, String candidateKeyRaw) {
        String provider = normalizeProvider(providerRaw);
        String label = providerDisplayName(provider);
        String apiKey = (candidateKeyRaw != null && !candidateKeyRaw.trim().isEmpty())
                ? candidateKeyRaw.trim()
                : getApiKey(provider);

        if (apiKey.isEmpty()) {
            return errorJson("Enter or save an API key for " + label + " first.");
        }

        try {
            String url;
            Map<String, String> headers = new LinkedHashMap<>();
            if (PROVIDER_OPENAI.equals(provider)) {
                url = openAiBaseUrl + "/v1/models";
                headers.put("Authorization", "Bearer " + apiKey);
            } else if (PROVIDER_CLAUDE.equals(provider)) {
                url = claudeBaseUrl + "/v1/models";
                headers.put("x-api-key", apiKey);
                headers.put("anthropic-version", "2023-06-01");
            } else {
                url = geminiBaseUrl + "/v1beta/models";
                headers.put("x-goog-api-key", apiKey);
            }

            HttpResult httpRes = executeHttp("GET", url, headers, null);
            if (httpRes.statusCode >= 200 && httpRes.statusCode < 300) {
                JSONObject ok = new JSONObject();
                ok.put("success", true);
                ok.put("provider", provider);
                ok.put("message", label + " API key is valid (HTTP " + httpRes.statusCode + ").");
                return ok.toString();
            }
            return errorJson(extractApiErrorMessage(httpRes.statusCode, httpRes.body, label));
        } catch (Exception e) {
            String msg = e.getMessage() != null ? e.getMessage() : e.toString();
            return errorJson("Failed to reach " + label + ": " + msg);
        }
    }

    private static class HttpResult {
        final int statusCode;
        final String body;

        HttpResult(int statusCode, String body) {
            this.statusCode = statusCode;
            this.body = body;
        }
    }

    private HttpResult executeHttp(String method, String urlString, Map<String, String> headers, String jsonBody) throws Exception {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlString);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod(method);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setUseCaches(false);
            if (headers != null) {
                for (Map.Entry<String, String> entry : headers.entrySet()) {
                    conn.setRequestProperty(entry.getKey(), entry.getValue());
                }
            }
            if (jsonBody != null) {
                conn.setDoOutput(true);
                byte[] payload = jsonBody.getBytes(StandardCharsets.UTF_8);
                conn.setFixedLengthStreamingMode(payload.length);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(payload);
                }
            }

            int status = conn.getResponseCode();
            InputStream stream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String body = readLimitedStream(stream, MAX_RESPONSE_BYTES);
            return new HttpResult(status, body);
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private static String readLimitedStream(InputStream is, int maxBytes) throws Exception {
        if (is == null) {
            return "";
        }
        try (InputStream stream = is; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int total = 0;
            int read;
            while ((read = stream.read(buf)) != -1) {
                int toWrite = Math.min(read, maxBytes - total);
                if (toWrite > 0) {
                    out.write(buf, 0, toWrite);
                    total += toWrite;
                }
                if (total >= maxBytes) {
                    break;
                }
            }
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }

    static class ParsedReply {
        final String cleanText;
        final List<String> followUps;

        ParsedReply(String cleanText, List<String> followUps) {
            this.cleanText = cleanText;
            this.followUps = followUps;
        }
    }

    static ParsedReply extractCrossQuestions(String rawReply) {
        String text = rawReply != null ? rawReply.replace("\r\n", "\n").trim() : "";
        List<String> followUps = new ArrayList<>();
        String marker = "[CROSS_QUESTIONS]";
        int idx = text.lastIndexOf(marker);
        if (idx >= 0) {
            String mainPart = text.substring(0, idx).trim();
            String tailPart = text.substring(idx + marker.length()).trim();
            String[] lines = tailPart.split("\n");
            for (String line : lines) {
                String cleaned = line.trim();
                if (cleaned.isEmpty()) {
                    continue;
                }
                if (cleaned.startsWith("[") && cleaned.endsWith("]")) {
                    break;
                }
                cleaned = cleaned.replaceFirst("^(?:[-*•]|\\d+[.)])\\s+", "").trim();
                if (!cleaned.isEmpty() && cleaned.length() <= 140) {
                    followUps.add(cleaned);
                    if (followUps.size() >= 3) {
                        break;
                    }
                }
            }
            if (!mainPart.isEmpty()) {
                text = mainPart;
            }
        }
        return new ParsedReply(text, followUps);
    }

    private static String stripTrailingSlash(String url) {
        if (url == null) {
            return "";
        }
        String trimmed = url.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return trimmed;
    }

    private static String errorJson(String message) {
        JSONObject res = new JSONObject();
        try {
            res.put("success", false);
            res.put("error", message != null ? message : "Unknown error");
        } catch (Exception ignored) {
        }
        return res.toString();
    }
}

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
 * Stores AI chatbot provider/model settings, execution mode, and per-provider API keys locally,
 * builds read-only or executable server prompts, calculates token usage and approximate costs,
 * and calls Gemini, OpenAI (ChatGPT), or Anthropic (Claude) HTTPS APIs.
 */
public class AiChatHelper {

    public static final String PREFS_NAME = "opsdeck_ai_chat_prefs";

    public static final String PROVIDER_GEMINI = "gemini";
    public static final String PROVIDER_OPENAI = "openai";
    public static final String PROVIDER_CLAUDE = "claude";

    public static final String MODE_READ_ONLY = "read_only";
    public static final String MODE_EXECUTABLE = "executable";

    public static final String DEFAULT_MODEL_GEMINI = "gemini-2.5-flash";
    public static final String DEFAULT_MODEL_OPENAI = "gpt-4o-mini";
    public static final String DEFAULT_MODEL_CLAUDE = "claude-sonnet-4-20250514";

    private static final String DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com";
    private static final String DEFAULT_OPENAI_BASE_URL = "https://api.openai.com";
    private static final String DEFAULT_CLAUDE_BASE_URL = "https://api.anthropic.com";

    private static final String KEY_ACTIVE_PROVIDER = "active_provider";
    private static final String KEY_EXECUTION_MODE = "execution_mode";
    private static final String KEY_MODEL_PREFIX = "model_";
    private static final String KEY_API_KEY_PREFIX = "api_key_";

    private static final String TOOL_EXEC_CMD = "execute_server_command";
    private static final int CONNECT_TIMEOUT_MS = 15_000;
    private static final int READ_TIMEOUT_MS = 45_000;
    private static final int MAX_HISTORY_MESSAGES = 20;
    private static final int MAX_CONTEXT_CHARS = 14_000;
    private static final int MAX_TOOL_STEPS = 8;
    private static final int MAX_TOOL_OUTPUT_CHARS = 8_000;
    private static final int MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

    public interface KeyValueStore {
        String getString(String key, String defValue);
        void putString(String key, String value);
        void remove(String key);
    }

    public interface CommandExecutor {
        String execCommand(String command);
    }

    public static class ChatMessage {
        public final String role;
        public final String content;

        public ChatMessage(String role, String content) {
            this.role = role;
            this.content = content;
        }
    }

    public static class ModelPricing {
        public final double inputPer1M;
        public final double outputPer1M;

        public ModelPricing(double inputPer1M, double outputPer1M) {
            this.inputPer1M = inputPer1M;
            this.outputPer1M = outputPer1M;
        }
    }

    public static class TokenUsage {
        public long inputTokens;
        public long outputTokens;
        public long totalTokens;
        public boolean estimated;

        public TokenUsage() {
        }

        public TokenUsage(long inputTokens, long outputTokens, long totalTokens, boolean estimated) {
            this.inputTokens = Math.max(0L, inputTokens);
            this.outputTokens = Math.max(0L, outputTokens);
            this.totalTokens = totalTokens > 0L ? totalTokens : (this.inputTokens + this.outputTokens);
            this.estimated = estimated;
        }

        public void add(TokenUsage other) {
            if (other == null) {
                return;
            }
            this.inputTokens += Math.max(0L, other.inputTokens);
            this.outputTokens += Math.max(0L, other.outputTokens);
            this.totalTokens = this.inputTokens + this.outputTokens;
            this.estimated = this.estimated || other.estimated;
        }
    }

    public static class ExecutedCommandRecord {
        public final String command;
        public final int exitCode;
        public final boolean success;
        public final String stdout;
        public final String stderr;
        public final String error;
        public final long durationMs;

        public ExecutedCommandRecord(
                String command,
                int exitCode,
                boolean success,
                String stdout,
                String stderr,
                String error,
                long durationMs
        ) {
            this.command = command != null ? command : "";
            this.exitCode = exitCode;
            this.success = success;
            this.stdout = stdout != null ? stdout : "";
            this.stderr = stderr != null ? stderr : "";
            this.error = error != null ? error : "";
            this.durationMs = Math.max(0L, durationMs);
        }

        public JSONObject toJson() throws Exception {
            JSONObject obj = new JSONObject();
            obj.put("command", command);
            obj.put("exitCode", exitCode);
            obj.put("success", success);
            obj.put("stdout", stdout);
            obj.put("stderr", stderr);
            if (!error.isEmpty()) {
                obj.put("error", error);
            }
            obj.put("durationMs", durationMs);
            return obj;
        }
    }

    private final KeyValueStore store;
    private final String geminiBaseUrl;
    private final String openAiBaseUrl;
    private final String claudeBaseUrl;
    private final CommandExecutor commandExecutor;

    public AiChatHelper(Context context) {
        this(context, null);
    }

    public AiChatHelper(Context context, CommandExecutor commandExecutor) {
        this(
                new SharedPrefsStore(context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)),
                DEFAULT_GEMINI_BASE_URL,
                DEFAULT_OPENAI_BASE_URL,
                DEFAULT_CLAUDE_BASE_URL,
                commandExecutor
        );
    }

    AiChatHelper(KeyValueStore store) {
        this(store, DEFAULT_GEMINI_BASE_URL, DEFAULT_OPENAI_BASE_URL, DEFAULT_CLAUDE_BASE_URL, null);
    }

    AiChatHelper(KeyValueStore store, String geminiBaseUrl, String openAiBaseUrl, String claudeBaseUrl) {
        this(store, geminiBaseUrl, openAiBaseUrl, claudeBaseUrl, null);
    }

    AiChatHelper(
            KeyValueStore store,
            String geminiBaseUrl,
            String openAiBaseUrl,
            String claudeBaseUrl,
            CommandExecutor commandExecutor
    ) {
        this.store = store;
        this.geminiBaseUrl = stripTrailingSlash(geminiBaseUrl);
        this.openAiBaseUrl = stripTrailingSlash(openAiBaseUrl);
        this.claudeBaseUrl = stripTrailingSlash(claudeBaseUrl);
        this.commandExecutor = commandExecutor;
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

    public static String normalizeMode(String raw) {
        if (raw == null) {
            return MODE_READ_ONLY;
        }
        String v = raw.trim().toLowerCase(Locale.ROOT);
        if ("executable".equals(v) || "exec".equals(v) || "execute".equals(v)) {
            return MODE_EXECUTABLE;
        }
        return MODE_READ_ONLY;
    }

    public String getExecutionMode() {
        return normalizeMode(store.getString(KEY_EXECUTION_MODE, MODE_READ_ONLY));
    }

    public void setExecutionMode(String mode) {
        store.putString(KEY_EXECUTION_MODE, normalizeMode(mode));
    }

    public static long estimateTokens(String text) {
        if (text == null || text.isEmpty()) {
            return 0L;
        }
        return (long) Math.ceil(text.length() / 4.0d);
    }

    public static ModelPricing getPricingForModel(String providerRaw, String modelRaw) {
        String provider = normalizeProvider(providerRaw);
        String m = modelRaw != null ? modelRaw.trim().toLowerCase(Locale.ROOT) : "";

        if (PROVIDER_OPENAI.equals(provider)) {
            if (m.contains("gpt-4o-mini")) {
                return new ModelPricing(0.15d, 0.60d);
            }
            if (m.contains("gpt-4o")) {
                return new ModelPricing(2.50d, 10.00d);
            }
            if (m.contains("gpt-4.1-nano")) {
                return new ModelPricing(0.10d, 0.40d);
            }
            if (m.contains("gpt-4.1-mini")) {
                return new ModelPricing(0.40d, 1.60d);
            }
            if (m.contains("gpt-4.1")) {
                return new ModelPricing(2.00d, 8.00d);
            }
            if (m.contains("gpt-5-nano")) {
                return new ModelPricing(0.05d, 0.40d);
            }
            if (m.contains("gpt-5-mini")) {
                return new ModelPricing(0.25d, 2.00d);
            }
            if (m.contains("gpt-5")) {
                return new ModelPricing(1.25d, 10.00d);
            }
            if (m.contains("o4-mini") || m.contains("o3-mini") || m.contains("o1-mini")) {
                return new ModelPricing(1.10d, 4.40d);
            }
            if (m.startsWith("o3") || m.startsWith("o1")) {
                return new ModelPricing(2.00d, 8.00d);
            }
            return new ModelPricing(0.15d, 0.60d);
        }

        if (PROVIDER_CLAUDE.equals(provider)) {
            if (m.contains("haiku")) {
                return new ModelPricing(0.80d, 4.00d);
            }
            if (m.contains("opus")) {
                return new ModelPricing(15.00d, 75.00d);
            }
            return new ModelPricing(3.00d, 15.00d);
        }

        if (m.contains("2.5-pro") || m.contains("1.5-pro") || m.contains("-pro")) {
            return new ModelPricing(1.25d, 10.00d);
        }
        if (m.contains("2.5-flash-lite") || m.contains("flash-lite")) {
            return new ModelPricing(0.10d, 0.40d);
        }
        if (m.contains("2.0-flash")) {
            return new ModelPricing(0.10d, 0.40d);
        }
        if (m.contains("1.5-flash")) {
            return new ModelPricing(0.075d, 0.30d);
        }
        return new ModelPricing(0.30d, 2.50d);
    }

    public static double calculateCostUsd(String provider, String model, long inputTokens, long outputTokens) {
        ModelPricing pricing = getPricingForModel(provider, model);
        double inCost = (Math.max(0L, inputTokens) / 1_000_000.0d) * pricing.inputPer1M;
        double outCost = (Math.max(0L, outputTokens) / 1_000_000.0d) * pricing.outputPer1M;
        return inCost + outCost;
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
            String activeModel = getModel(active);
            ModelPricing activePricing = getPricingForModel(active, activeModel);
            root.put("success", true);
            root.put("activeProvider", active);
            root.put("activeModel", activeModel);
            root.put("executionMode", getExecutionMode());
            root.put("hasActiveKey", hasApiKey(active));
            root.put("activePricing", new JSONObject()
                    .put("inputPer1M", activePricing.inputPer1M)
                    .put("outputPer1M", activePricing.outputPer1M));

            JSONObject providers = new JSONObject();
            String[] ids = {PROVIDER_GEMINI, PROVIDER_OPENAI, PROVIDER_CLAUDE};
            for (String id : ids) {
                String key = getApiKey(id);
                String pModel = getModel(id);
                ModelPricing pricing = getPricingForModel(id, pModel);
                JSONObject pObj = new JSONObject();
                pObj.put("id", id);
                pObj.put("label", providerDisplayName(id));
                pObj.put("model", pModel);
                pObj.put("defaultModel", defaultModelForProvider(id));
                pObj.put("hasKey", !key.isEmpty());
                pObj.put("maskedKey", maskApiKey(key));
                pObj.put("inputPer1M", pricing.inputPer1M);
                pObj.put("outputPer1M", pricing.outputPer1M);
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

            if (input.has("executionMode")) {
                setExecutionMode(input.optString("executionMode", MODE_READ_ONLY));
            } else if (input.has("mode")) {
                setExecutionMode(input.optString("mode", MODE_READ_ONLY));
            }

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

    public String estimateContextJson(String historyJson, String serverContext, String draftQuestion, String modeOverride) {
        try {
            String provider = getActiveProvider();
            String model = getModel(provider);
            String mode = (modeOverride != null && !modeOverride.trim().isEmpty())
                    ? normalizeMode(modeOverride)
                    : getExecutionMode();
            String systemPrompt = MODE_EXECUTABLE.equals(mode)
                    ? buildExecutableSystemPrompt(serverContext)
                    : buildReadOnlySystemPrompt(serverContext);
            List<ChatMessage> messages = parseHistoryJson(historyJson, draftQuestion);
            long contextTokens = estimateContextTokens(systemPrompt, messages);
            ModelPricing pricing = getPricingForModel(provider, model);
            double approxInputCostUsd = calculateCostUsd(provider, model, contextTokens, 0L);

            JSONObject res = new JSONObject();
            res.put("success", true);
            res.put("provider", provider);
            res.put("model", model);
            res.put("mode", mode);
            res.put("contextTokens", contextTokens);
            res.put("approxInputCostUsd", approxInputCostUsd);
            res.put("inputPer1M", pricing.inputPer1M);
            res.put("outputPer1M", pricing.outputPer1M);
            return res.toString();
        } catch (Exception e) {
            return errorJson("Failed to estimate context");
        }
    }

    private static long estimateContextTokens(String systemPrompt, List<ChatMessage> messages) {
        long tokens = estimateTokens(systemPrompt);
        if (messages != null) {
            for (ChatMessage msg : messages) {
                if (msg != null) {
                    tokens += estimateTokens(msg.content) + 4L;
                }
            }
        }
        return tokens;
    }

    private static String sanitizeServerContext(String serverContext) {
        String safeContext = serverContext != null ? serverContext.trim() : "";
        if (safeContext.length() > MAX_CONTEXT_CHARS) {
            safeContext = safeContext.substring(0, MAX_CONTEXT_CHARS) + "\n...[snapshot truncated]";
        }
        if (safeContext.isEmpty()) {
            safeContext = "No SSH server is currently connected. Answer general server administration questions or guide the user to connect to a server.";
        }
        return safeContext;
    }

    public static String buildReadOnlySystemPrompt(String serverContext) {
        String safeContext = sanitizeServerContext(serverContext);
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

    public static String buildExecutableSystemPrompt(String serverContext) {
        String safeContext = sanitizeServerContext(serverContext);
        return "You are OpsDeck Server Assistant in EXECUTABLE mode inside an SSH server management app.\n\n"
                + "EXECUTION & TOOL RULES:\n"
                + "1. You have the `" + TOOL_EXEC_CMD + "` tool to execute shell commands directly on the connected SSH server.\n"
                + "2. You may run any diagnostic, inspection, service, file, Docker, PM2, Nginx, or system command requested or needed to solve the user's task.\n"
                + "3. Never fabricate command results. Always inspect the actual `stdout`, `stderr`, and `exitCode` returned by `" + TOOL_EXEC_CMD + "` before reporting outcomes.\n"
                + "4. If a command fails or SSH is disconnected, report the exact error/exit code and suggest next steps.\n"
                + "5. Prefer concise, clear, mobile-friendly summaries of what commands you ran and what changed.\n"
                + "6. When helpful, end with up to 3 short follow-up actions or questions formatted strictly at the very end as:\n"
                + "[CROSS_QUESTIONS]\n"
                + "- Short follow-up 1\n"
                + "- Short follow-up 2\n\n"
                + "--- LIVE SERVER SNAPSHOT ---\n"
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

    private static final String TOOL_DESCRIPTION = "Execute a shell command on the connected remote server via SSH and return stdout, stderr, and exitCode.";
    private static final String TOOL_COMMAND_DESC = "The shell command to run on the connected server.";

    static JSONObject buildGeminiRequestBody(String systemPrompt, List<ChatMessage> messages) throws Exception {
        return buildGeminiRequestBody(systemPrompt, messages, false);
    }

    static JSONObject buildGeminiRequestBody(String systemPrompt, List<ChatMessage> messages, boolean executableMode) throws Exception {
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

        if (executableMode) {
            JSONObject commandProp = new JSONObject()
                    .put("type", "STRING")
                    .put("description", TOOL_COMMAND_DESC);
            JSONObject props = new JSONObject().put("command", commandProp);
            JSONObject params = new JSONObject()
                    .put("type", "OBJECT")
                    .put("properties", props)
                    .put("required", new JSONArray().put("command"));
            JSONObject fnDecl = new JSONObject()
                    .put("name", TOOL_EXEC_CMD)
                    .put("description", TOOL_DESCRIPTION)
                    .put("parameters", params);
            root.put("tools", new JSONArray().put(
                    new JSONObject().put("functionDeclarations", new JSONArray().put(fnDecl))
            ));
        }

        return root;
    }

    static JSONObject buildOpenAiRequestBody(String model, String systemPrompt, List<ChatMessage> messages) throws Exception {
        return buildOpenAiRequestBody(model, systemPrompt, messages, false);
    }

    static JSONObject buildOpenAiRequestBody(String model, String systemPrompt, List<ChatMessage> messages, boolean executableMode) throws Exception {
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

        if (executableMode) {
            JSONObject commandProp = new JSONObject()
                    .put("type", "string")
                    .put("description", TOOL_COMMAND_DESC);
            JSONObject params = new JSONObject()
                    .put("type", "object")
                    .put("properties", new JSONObject().put("command", commandProp))
                    .put("required", new JSONArray().put("command"));
            JSONObject fnObj = new JSONObject()
                    .put("name", TOOL_EXEC_CMD)
                    .put("description", TOOL_DESCRIPTION)
                    .put("parameters", params);
            root.put("tools", new JSONArray().put(
                    new JSONObject().put("type", "function").put("function", fnObj)
            ));
        }
        return root;
    }

    static JSONObject buildClaudeRequestBody(String model, String systemPrompt, List<ChatMessage> messages) throws Exception {
        return buildClaudeRequestBody(model, systemPrompt, messages, false);
    }

    static JSONObject buildClaudeRequestBody(String model, String systemPrompt, List<ChatMessage> messages, boolean executableMode) throws Exception {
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

        if (executableMode) {
            JSONObject commandProp = new JSONObject()
                    .put("type", "string")
                    .put("description", TOOL_COMMAND_DESC);
            JSONObject inputSchema = new JSONObject()
                    .put("type", "object")
                    .put("properties", new JSONObject().put("command", commandProp))
                    .put("required", new JSONArray().put("command"));
            JSONObject toolObj = new JSONObject()
                    .put("name", TOOL_EXEC_CMD)
                    .put("description", TOOL_DESCRIPTION)
                    .put("input_schema", inputSchema);
            root.put("tools", new JSONArray().put(toolObj));
        }
        return root;
    }

    private static boolean isReasoningOpenAiModel(String model) {
        if (model == null) {
            return false;
        }
        String lower = model.trim().toLowerCase(Locale.ROOT);
        return lower.startsWith("o1") || lower.startsWith("o3") || lower.startsWith("o4") || lower.startsWith("gpt-5");
    }

    static class ToolCallRequest {
        final String id;
        final String name;
        final String command;

        ToolCallRequest(String id, String name, String command) {
            this.id = id != null ? id : "";
            this.name = name != null ? name : "";
            this.command = command != null ? command : "";
        }
    }

    static class ProviderTurnResult {
        final String text;
        final List<ToolCallRequest> toolCalls;
        final TokenUsage usage;
        final JSONObject rawGeminiContent;
        final JSONObject rawOpenAiMessage;
        final JSONArray rawClaudeContent;

        ProviderTurnResult(
                String text,
                List<ToolCallRequest> toolCalls,
                TokenUsage usage,
                JSONObject rawGeminiContent,
                JSONObject rawOpenAiMessage,
                JSONArray rawClaudeContent
        ) {
            this.text = text != null ? text : "";
            this.toolCalls = toolCalls != null ? toolCalls : new ArrayList<>();
            this.usage = usage;
            this.rawGeminiContent = rawGeminiContent;
            this.rawOpenAiMessage = rawOpenAiMessage;
            this.rawClaudeContent = rawClaudeContent;
        }
    }

    static ProviderTurnResult parseGeminiTurnResult(String rawJson, boolean allowTools) throws Exception {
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
        List<ToolCallRequest> toolCalls = new ArrayList<>();
        for (int i = 0; i < parts.length(); i++) {
            JSONObject part = parts.optJSONObject(i);
            if (part == null) {
                continue;
            }
            if (allowTools && part.has("functionCall")) {
                JSONObject fc = part.optJSONObject("functionCall");
                if (fc != null) {
                    String fnName = fc.optString("name", "");
                    JSONObject args = fc.optJSONObject("args");
                    String cmd = args != null ? args.optString("command", "") : "";
                    toolCalls.add(new ToolCallRequest("gem_" + i, fnName, cmd));
                }
                continue;
            }
            if (part.optBoolean("thought", false)) {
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

        TokenUsage usage = null;
        JSONObject meta = root.optJSONObject("usageMetadata");
        if (meta != null) {
            long inTok = meta.optLong("promptTokenCount", 0L);
            long candTok = meta.optLong("candidatesTokenCount", 0L);
            long thoughtTok = meta.optLong("thoughtsTokenCount", 0L);
            long totalTok = meta.optLong("totalTokenCount", 0L);
            long outTok = candTok + thoughtTok;
            if (outTok == 0L && totalTok > inTok) {
                outTok = totalTok - inTok;
            }
            if (inTok > 0L || outTok > 0L || totalTok > 0L) {
                usage = new TokenUsage(inTok, outTok, totalTok, false);
            }
        }

        String result = sb.toString().trim();
        if (result.isEmpty() && toolCalls.isEmpty()) {
            throw new IllegalStateException("Gemini returned blank text.");
        }
        return new ProviderTurnResult(result, toolCalls, usage, content, null, null);
    }

    static ProviderTurnResult parseOpenAiTurnResult(String rawJson, boolean allowTools) throws Exception {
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

        List<ToolCallRequest> toolCalls = new ArrayList<>();
        if (allowTools) {
            JSONArray tcArr = message.optJSONArray("tool_calls");
            if (tcArr != null) {
                for (int i = 0; i < tcArr.length(); i++) {
                    JSONObject tc = tcArr.optJSONObject(i);
                    if (tc == null) {
                        continue;
                    }
                    String tcId = tc.optString("id", "tc_" + i);
                    JSONObject fn = tc.optJSONObject("function");
                    String fnName = fn != null ? fn.optString("name", "") : "";
                    String rawArgs = fn != null ? fn.optString("arguments", "{}") : "{}";
                    String cmd = "";
                    try {
                        JSONObject argsObj = new JSONObject(rawArgs);
                        cmd = argsObj.optString("command", "");
                    } catch (Exception ignored) {
                    }
                    toolCalls.add(new ToolCallRequest(tcId, fnName, cmd));
                }
            }
        }

        String textResult = "";
        Object contentObj = message.opt("content");
        if (contentObj instanceof String) {
            textResult = ((String) contentObj).trim();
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
            textResult = sb.toString().trim();
        }
        if (textResult.isEmpty()) {
            textResult = message.optString("refusal", "").trim();
        }

        TokenUsage usage = null;
        JSONObject uObj = root.optJSONObject("usage");
        if (uObj != null) {
            long inTok = uObj.optLong("prompt_tokens", 0L);
            long outTok = uObj.optLong("completion_tokens", 0L);
            long totalTok = uObj.optLong("total_tokens", 0L);
            if (inTok > 0L || outTok > 0L || totalTok > 0L) {
                usage = new TokenUsage(inTok, outTok, totalTok, false);
            }
        }

        if (textResult.isEmpty() && toolCalls.isEmpty()) {
            throw new IllegalStateException("ChatGPT returned blank text.");
        }
        return new ProviderTurnResult(textResult, toolCalls, usage, null, message, null);
    }

    static ProviderTurnResult parseClaudeTurnResult(String rawJson, boolean allowTools) throws Exception {
        JSONObject root = new JSONObject(rawJson);
        JSONArray content = root.optJSONArray("content");
        if (content == null || content.length() == 0) {
            throw new IllegalStateException("Claude returned an empty response.");
        }

        StringBuilder sb = new StringBuilder();
        List<ToolCallRequest> toolCalls = new ArrayList<>();
        for (int i = 0; i < content.length(); i++) {
            JSONObject block = content.optJSONObject(i);
            if (block == null) {
                continue;
            }
            String blockType = block.optString("type", "");
            if ("text".equals(blockType)) {
                String text = block.optString("text", "");
                if (!text.isEmpty()) {
                    if (sb.length() > 0) {
                        sb.append('\n');
                    }
                    sb.append(text);
                }
            } else if (allowTools && "tool_use".equals(blockType)) {
                String tcId = block.optString("id", "claude_" + i);
                String fnName = block.optString("name", "");
                JSONObject input = block.optJSONObject("input");
                String cmd = input != null ? input.optString("command", "") : "";
                toolCalls.add(new ToolCallRequest(tcId, fnName, cmd));
            }
        }

        TokenUsage usage = null;
        JSONObject uObj = root.optJSONObject("usage");
        if (uObj != null) {
            long inTok = uObj.optLong("input_tokens", 0L)
                    + uObj.optLong("cache_creation_input_tokens", 0L)
                    + uObj.optLong("cache_read_input_tokens", 0L);
            long outTok = uObj.optLong("output_tokens", 0L);
            if (inTok > 0L || outTok > 0L) {
                usage = new TokenUsage(inTok, outTok, inTok + outTok, false);
            }
        }

        String result = sb.toString().trim();
        if (result.isEmpty() && toolCalls.isEmpty()) {
            throw new IllegalStateException("Claude returned blank text.");
        }
        return new ProviderTurnResult(result, toolCalls, usage, null, null, content);
    }

    static String parseGeminiResponseText(String rawJson) throws Exception {
        return parseGeminiTurnResult(rawJson, false).text;
    }

    static String parseOpenAiResponseText(String rawJson) throws Exception {
        return parseOpenAiTurnResult(rawJson, false).text;
    }

    static String parseClaudeResponseText(String rawJson) throws Exception {
        return parseClaudeTurnResult(rawJson, false).text;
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

    private static String truncateToolText(String text, int maxChars) {
        if (text == null || text.isEmpty()) {
            return "";
        }
        if (text.length() <= maxChars) {
            return text;
        }
        return text.substring(0, maxChars) + "\n...[truncated]";
    }

    private JSONObject executeToolCall(ToolCallRequest call, List<ExecutedCommandRecord> executedLog) throws Exception {
        String command = call.command != null ? call.command.trim() : "";
        if (!TOOL_EXEC_CMD.equals(call.name)) {
            return new JSONObject()
                    .put("success", false)
                    .put("exitCode", 1)
                    .put("error", "Unknown tool: " + call.name);
        }
        if (command.isEmpty()) {
            return new JSONObject()
                    .put("success", false)
                    .put("exitCode", 1)
                    .put("error", "Command cannot be empty");
        }
        if (commandExecutor == null) {
            ExecutedCommandRecord rec = new ExecutedCommandRecord(
                    command, 1, false, "", "", "SSH command executor is unavailable.", 0L
            );
            executedLog.add(rec);
            return new JSONObject()
                    .put("success", false)
                    .put("exitCode", 1)
                    .put("error", "SSH command executor is unavailable.");
        }

        long startMs = System.currentTimeMillis();
        String rawExecJson = commandExecutor.execCommand(command);
        long durationMs = Math.max(0L, System.currentTimeMillis() - startMs);

        JSONObject parsedExec;
        try {
            parsedExec = new JSONObject(rawExecJson != null ? rawExecJson : "{}");
        } catch (Exception e) {
            parsedExec = new JSONObject()
                    .put("success", false)
                    .put("exitCode", 1)
                    .put("error", "Invalid executor output");
        }

        boolean success = parsedExec.optBoolean("success", false);
        int exitCode = parsedExec.optInt("exitCode", success ? 0 : 1);
        String stdout = truncateToolText(parsedExec.optString("stdout", ""), MAX_TOOL_OUTPUT_CHARS);
        String stderr = truncateToolText(parsedExec.optString("stderr", ""), MAX_TOOL_OUTPUT_CHARS);
        String error = parsedExec.optString("error", "");

        executedLog.add(new ExecutedCommandRecord(command, exitCode, success, stdout, stderr, error, durationMs));

        JSONObject toolResult = new JSONObject();
        toolResult.put("success", success);
        toolResult.put("exitCode", exitCode);
        toolResult.put("stdout", stdout);
        toolResult.put("stderr", stderr);
        if (!error.isEmpty()) {
            toolResult.put("error", error);
        }
        return toolResult;
    }

    /**
     * Sends a server Q&A or executable command-loop request using the persisted mode.
     */
    public String askServerQuestion(String question, String historyJson, String serverContext) {
        return askServerQuestion(question, historyJson, serverContext, null);
    }

    /**
     * Sends a server Q&A or executable command-loop request to the configured AI provider.
     */
    public String askServerQuestion(String question, String historyJson, String serverContext, String modeOverride) {
        String cleanQuestion = question != null ? question.trim() : "";
        if (cleanQuestion.isEmpty()) {
            return errorJson("Please enter a question about your server.");
        }

        String provider = getActiveProvider();
        String model = getModel(provider);
        String apiKey = getApiKey(provider);
        String label = providerDisplayName(provider);
        String effectiveMode = (modeOverride != null && !modeOverride.trim().isEmpty())
                ? normalizeMode(modeOverride)
                : getExecutionMode();
        boolean executableMode = MODE_EXECUTABLE.equals(effectiveMode);

        if (apiKey.isEmpty()) {
            return errorJson("No API key configured for " + label + ". Add your key in Settings → AI Chatbot & Model.");
        }

        List<ChatMessage> messages = parseHistoryJson(historyJson, cleanQuestion);
        if (messages.isEmpty()) {
            return errorJson("Please enter a question about your server.");
        }

        String systemPrompt = executableMode
                ? buildExecutableSystemPrompt(serverContext)
                : buildReadOnlySystemPrompt(serverContext);
        long contextEstimateTokens = estimateContextTokens(systemPrompt, messages);

        try {
            String url;
            Map<String, String> headers = new LinkedHashMap<>();
            headers.put("Content-Type", "application/json; charset=utf-8");
            JSONObject body;

            if (PROVIDER_OPENAI.equals(provider)) {
                url = openAiBaseUrl + "/v1/chat/completions";
                headers.put("Authorization", "Bearer " + apiKey);
                body = buildOpenAiRequestBody(model, systemPrompt, messages, executableMode);
            } else if (PROVIDER_CLAUDE.equals(provider)) {
                url = claudeBaseUrl + "/v1/messages";
                headers.put("x-api-key", apiKey);
                headers.put("anthropic-version", "2023-06-01");
                body = buildClaudeRequestBody(model, systemPrompt, messages, executableMode);
            } else {
                String encodedModel = URLEncoder.encode(model, StandardCharsets.UTF_8.name()).replace("+", "%20");
                url = geminiBaseUrl + "/v1beta/models/" + encodedModel + ":generateContent";
                headers.put("x-goog-api-key", apiKey);
                body = buildGeminiRequestBody(systemPrompt, messages, executableMode);
            }

            TokenUsage totalUsage = new TokenUsage();
            List<ExecutedCommandRecord> executedCommands = new ArrayList<>();
            String rawReply = "";
            int maxIterations = executableMode ? (MAX_TOOL_STEPS + 1) : 1;

            for (int step = 0; step < maxIterations; step++) {
                boolean allowToolsThisStep = executableMode && (step < MAX_TOOL_STEPS);
                if (executableMode && !allowToolsThisStep) {
                    body.remove("tools");
                    body.remove("toolConfig");
                }

                String requestPayload = body.toString();
                HttpResult httpRes = executeHttp("POST", url, headers, requestPayload);
                if (httpRes.statusCode < 200 || httpRes.statusCode >= 300) {
                    return errorJson(extractApiErrorMessage(httpRes.statusCode, httpRes.body, label));
                }

                ProviderTurnResult turn;
                if (PROVIDER_OPENAI.equals(provider)) {
                    turn = parseOpenAiTurnResult(httpRes.body, allowToolsThisStep);
                } else if (PROVIDER_CLAUDE.equals(provider)) {
                    turn = parseClaudeTurnResult(httpRes.body, allowToolsThisStep);
                } else {
                    turn = parseGeminiTurnResult(httpRes.body, allowToolsThisStep);
                }

                if (turn.usage != null) {
                    totalUsage.add(turn.usage);
                } else {
                    long estIn = estimateTokens(requestPayload);
                    long estOut = Math.max(1L, estimateTokens(turn.text));
                    totalUsage.add(new TokenUsage(estIn, estOut, estIn + estOut, true));
                }

                if (!allowToolsThisStep || turn.toolCalls.isEmpty()) {
                    rawReply = turn.text;
                    break;
                }

                if (PROVIDER_OPENAI.equals(provider)) {
                    JSONArray msgArr = body.getJSONArray("messages");
                    msgArr.put(turn.rawOpenAiMessage);
                    for (ToolCallRequest call : turn.toolCalls) {
                        JSONObject toolRes = executeToolCall(call, executedCommands);
                        msgArr.put(new JSONObject()
                                .put("role", "tool")
                                .put("tool_call_id", call.id)
                                .put("content", toolRes.toString()));
                    }
                } else if (PROVIDER_CLAUDE.equals(provider)) {
                    JSONArray msgArr = body.getJSONArray("messages");
                    msgArr.put(new JSONObject()
                            .put("role", "assistant")
                            .put("content", turn.rawClaudeContent));
                    JSONArray resultBlocks = new JSONArray();
                    for (ToolCallRequest call : turn.toolCalls) {
                        JSONObject toolRes = executeToolCall(call, executedCommands);
                        resultBlocks.put(new JSONObject()
                                .put("type", "tool_result")
                                .put("tool_use_id", call.id)
                                .put("content", toolRes.toString()));
                    }
                    msgArr.put(new JSONObject()
                            .put("role", "user")
                            .put("content", resultBlocks));
                } else {
                    JSONArray contents = body.getJSONArray("contents");
                    contents.put(turn.rawGeminiContent);
                    JSONArray fnResponses = new JSONArray();
                    for (ToolCallRequest call : turn.toolCalls) {
                        JSONObject toolRes = executeToolCall(call, executedCommands);
                        fnResponses.put(new JSONObject().put("functionResponse", new JSONObject()
                                .put("name", call.name)
                                .put("response", toolRes)));
                    }
                    contents.put(new JSONObject()
                            .put("role", "user")
                            .put("parts", fnResponses));
                }
            }

            if (rawReply.isEmpty() && !executedCommands.isEmpty()) {
                rawReply = "Executed " + executedCommands.size() + " command(s) on the server.";
            }

            ParsedReply parsedReply = extractCrossQuestions(rawReply);
            ModelPricing pricing = getPricingForModel(provider, model);
            double approxCostUsd = calculateCostUsd(provider, model, totalUsage.inputTokens, totalUsage.outputTokens);

            JSONObject ok = new JSONObject();
            ok.put("success", true);
            ok.put("provider", provider);
            ok.put("providerLabel", label);
            ok.put("model", model);
            ok.put("mode", effectiveMode);
            ok.put("reply", parsedReply.cleanText);

            JSONArray followUpsArr = new JSONArray();
            for (String fq : parsedReply.followUps) {
                followUpsArr.put(fq);
            }
            ok.put("followUps", followUpsArr);

            JSONObject usageObj = new JSONObject();
            usageObj.put("inputTokens", totalUsage.inputTokens);
            usageObj.put("outputTokens", totalUsage.outputTokens);
            usageObj.put("totalTokens", totalUsage.totalTokens);
            usageObj.put("estimated", totalUsage.estimated);
            usageObj.put("approxCostUsd", approxCostUsd);
            usageObj.put("inputPer1M", pricing.inputPer1M);
            usageObj.put("outputPer1M", pricing.outputPer1M);
            ok.put("usage", usageObj);
            ok.put("contextEstimateTokens", contextEstimateTokens);

            JSONArray execArr = new JSONArray();
            for (ExecutedCommandRecord rec : executedCommands) {
                execArr.put(rec.toJson());
            }
            ok.put("executedCommands", execArr);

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

package com.spacetotech.serverctl;

import static org.junit.Assert.*;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

public class AiChatHelperTest {

    private static class InMemoryStore implements AiChatHelper.KeyValueStore {
        private final Map<String, String> data = new HashMap<>();

        @Override
        public String getString(String key, String defValue) {
            return data.containsKey(key) ? data.get(key) : defValue;
        }

        @Override
        public void putString(String key, String value) {
            data.put(key, value);
        }

        @Override
        public void remove(String key) {
            data.remove(key);
        }
    }

    @Test
    public void normalizesProvidersAndDefaults() {
        assertEquals(AiChatHelper.PROVIDER_GEMINI, AiChatHelper.normalizeProvider(null));
        assertEquals(AiChatHelper.PROVIDER_GEMINI, AiChatHelper.normalizeProvider("Google"));
        assertEquals(AiChatHelper.PROVIDER_OPENAI, AiChatHelper.normalizeProvider("chatgpt"));
        assertEquals(AiChatHelper.PROVIDER_OPENAI, AiChatHelper.normalizeProvider("OpenAI"));
        assertEquals(AiChatHelper.PROVIDER_CLAUDE, AiChatHelper.normalizeProvider("claude"));
        assertEquals(AiChatHelper.PROVIDER_CLAUDE, AiChatHelper.normalizeProvider("Anthropic"));

        assertEquals(AiChatHelper.DEFAULT_MODEL_GEMINI, AiChatHelper.defaultModelForProvider("gemini"));
        assertEquals(AiChatHelper.DEFAULT_MODEL_OPENAI, AiChatHelper.defaultModelForProvider("openai"));
        assertEquals(AiChatHelper.DEFAULT_MODEL_CLAUDE, AiChatHelper.defaultModelForProvider("claude"));
    }

    @Test
    public void persistsPerProviderKeysAndNeverExposesRawKeyInConfigJson() throws Exception {
        AiChatHelper helper = new AiChatHelper(new InMemoryStore());

        // Save Gemini key
        JSONObject saveGemini = new JSONObject(helper.saveConfigFromJson(
                new JSONObject()
                        .put("provider", "gemini")
                        .put("model", "gemini-2.5-pro")
                        .put("apiKey", "AIzaSyTestSecretKey9876")
                        .toString()
        ));
        assertTrue(saveGemini.getBoolean("success"));
        assertEquals("gemini", saveGemini.getString("activeProvider"));
        assertEquals("gemini-2.5-pro", saveGemini.getString("activeModel"));
        assertTrue(saveGemini.getBoolean("hasActiveKey"));
        assertFalse(saveGemini.toString().contains("AIzaSyTestSecretKey9876"));

        // Switch to ChatGPT and save OpenAI key
        helper.saveConfigFromJson(
                new JSONObject()
                        .put("provider", "openai")
                        .put("model", "gpt-4o")
                        .put("apiKey", "sk-proj-OpenAiSecret1234")
                        .toString()
        );

        // Switch back to Gemini without re-entering key -> Gemini key & model preserved
        JSONObject backToGemini = new JSONObject(helper.saveConfigFromJson(
                new JSONObject().put("provider", "gemini").toString()
        ));
        assertEquals("gemini", backToGemini.getString("activeProvider"));
        assertEquals("gemini-2.5-pro", backToGemini.getString("activeModel"));
        assertTrue(backToGemini.getBoolean("hasActiveKey"));

        JSONObject providers = backToGemini.getJSONObject("providers");
        assertTrue(providers.getJSONObject("openai").getBoolean("hasKey"));
        assertEquals("sk-p••••••1234", providers.getJSONObject("openai").getString("maskedKey"));
        assertFalse(providers.getJSONObject("claude").getBoolean("hasKey"));

        // Clear only OpenAI key
        helper.clearApiKey("openai");
        assertFalse(helper.hasApiKey("openai"));
        assertTrue(helper.hasApiKey("gemini"));
    }

    @Test
    public void enforcesStrictReadOnlySystemPromptAndBuildsToolFreePayloads() throws Exception {
        String systemPrompt = AiChatHelper.buildReadOnlySystemPrompt("Hostname: prod-1\nCPU: 14.2%");
        assertTrue(systemPrompt.contains("CANNOT execute any commands"));
        assertTrue(systemPrompt.contains("ZERO tools and ZERO execution capabilities"));
        assertTrue(systemPrompt.contains("Understand the current problem statement first"));
        assertTrue(systemPrompt.contains("clarifying cross-questions"));
        assertTrue(systemPrompt.contains("Hostname: prod-1"));

        List<AiChatHelper.ChatMessage> messages = AiChatHelper.parseHistoryJson(
                new JSONArray()
                        .put(new JSONObject().put("role", "assistant").put("content", "leading assistant ignored"))
                        .put(new JSONObject().put("role", "user").put("content", "How is CPU?"))
                        .put(new JSONObject().put("role", "assistant").put("content", "CPU is 14.2%."))
                        .toString(),
                "What about RAM?"
        );
        assertEquals(3, messages.size());
        assertEquals("user", messages.get(0).role);
        assertEquals("assistant", messages.get(1).role);
        assertEquals("user", messages.get(2).role);

        // Gemini payload: no tools/functions
        JSONObject geminiBody = AiChatHelper.buildGeminiRequestBody(systemPrompt, messages);
        assertFalse(geminiBody.has("tools"));
        assertFalse(geminiBody.has("toolConfig"));
        assertEquals("model", geminiBody.getJSONArray("contents").getJSONObject(1).getString("role"));

        // OpenAI standard vs reasoning payload: no tools/functions
        JSONObject openAiStd = AiChatHelper.buildOpenAiRequestBody("gpt-4o-mini", systemPrompt, messages);
        assertFalse(openAiStd.has("tools"));
        assertFalse(openAiStd.has("functions"));
        assertTrue(openAiStd.has("temperature"));
        assertEquals("system", openAiStd.getJSONArray("messages").getJSONObject(0).getString("role"));

        JSONObject openAiReasoning = AiChatHelper.buildOpenAiRequestBody("o4-mini", systemPrompt, messages);
        assertFalse(openAiReasoning.has("temperature"));
        assertEquals(1536, openAiReasoning.getInt("max_completion_tokens"));

        // Claude payload: no tools/functions
        JSONObject claudeBody = AiChatHelper.buildClaudeRequestBody("claude-sonnet-4-20250514", systemPrompt, messages);
        assertFalse(claudeBody.has("tools"));
        assertEquals(systemPrompt, claudeBody.getString("system"));
        assertEquals(3, claudeBody.getJSONArray("messages").length());
    }

    @Test
    public void parsesProviderResponsesAndErrorsCleanly() throws Exception {
        String geminiJson = new JSONObject()
                .put("candidates", new JSONArray().put(
                        new JSONObject().put("content", new JSONObject().put("parts", new JSONArray()
                                .put(new JSONObject().put("thought", true).put("text", "internal reasoning"))
                                .put(new JSONObject().put("text", "Server CPU is healthy at 14.2%."))
                        ))
                ))
                .toString();
        assertEquals("Server CPU is healthy at 14.2%.", AiChatHelper.parseGeminiResponseText(geminiJson));

        String openAiJson = new JSONObject()
                .put("choices", new JSONArray().put(
                        new JSONObject().put("message", new JSONObject().put("content", "RAM is 48% used."))
                ))
                .toString();
        assertEquals("RAM is 48% used.", AiChatHelper.parseOpenAiResponseText(openAiJson));

        String claudeJson = new JSONObject()
                .put("content", new JSONArray().put(
                        new JSONObject().put("type", "text").put("text", "Disk usage is 32%.")
                ))
                .toString();
        assertEquals("Disk usage is 32%.", AiChatHelper.parseClaudeResponseText(claudeJson));

        String err = AiChatHelper.extractApiErrorMessage(401, "{\"error\":{\"message\":\"Invalid API key\"}}", "OpenAI");
        assertTrue(err.contains("401"));
        assertTrue(err.contains("Invalid API key"));
    }

    @Test
    public void extractsCrossQuestionsCleanlyFromAssistantReplies() {
        String raw = "Your PM2 app `api` has 12 restarts and RAM is 86%.\n\nWhich error are users seeing?\n\n[CROSS_QUESTIONS]\n- It returns 502 Bad Gateway\n- Check PM2 memory usage\n- Compare Nginx proxy port\n- Fourth extra item ignored";
        AiChatHelper.ParsedReply parsed = AiChatHelper.extractCrossQuestions(raw);
        assertFalse(parsed.cleanText.contains("[CROSS_QUESTIONS]"));
        assertTrue(parsed.cleanText.contains("Which error are users seeing?"));
        assertEquals(3, parsed.followUps.size());
        assertEquals("It returns 502 Bad Gateway", parsed.followUps.get(0));
        assertEquals("Check PM2 memory usage", parsed.followUps.get(1));
        assertEquals("Compare Nginx proxy port", parsed.followUps.get(2));

        AiChatHelper.ParsedReply plain = AiChatHelper.extractCrossQuestions("Everything looks normal.");
        assertEquals("Everything looks normal.", plain.cleanText);
        assertTrue(plain.followUps.isEmpty());
    }

    @Test
    public void endToEndHttpCallsWorkForGeminiOpenAiAndClaude() throws Exception {
        AtomicReference<String> lastPath = new AtomicReference<>();
        AtomicReference<String> lastAuthHeader = new AtomicReference<>();
        AtomicReference<String> lastBody = new AtomicReference<>();
        AtomicBoolean running = new AtomicBoolean(true);

        ServerSocket server = new ServerSocket(0, 10, InetAddress.getByName("127.0.0.1"));
        Thread serverThread = new Thread(() -> {
            while (running.get()) {
                try (Socket socket = server.accept()) {
                    BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
                    String requestLine = reader.readLine();
                    if (requestLine == null || requestLine.isEmpty()) {
                        continue;
                    }
                    String[] reqParts = requestLine.split(" ");
                    String method = reqParts.length > 0 ? reqParts[0] : "GET";
                    String path = reqParts.length > 1 ? reqParts[1] : "/";
                    lastPath.set(path);

                    Map<String, String> headers = new HashMap<>();
                    int contentLength = 0;
                    String line;
                    while ((line = reader.readLine()) != null && !line.isEmpty()) {
                        int colon = line.indexOf(':');
                        if (colon > 0) {
                            String hName = line.substring(0, colon).trim().toLowerCase(Locale.ROOT);
                            String hVal = line.substring(colon + 1).trim();
                            headers.put(hName, hVal);
                            if ("content-length".equals(hName)) {
                                contentLength = Integer.parseInt(hVal);
                            }
                        }
                    }

                    char[] bodyChars = new char[contentLength];
                    int readTotal = 0;
                    while (readTotal < contentLength) {
                        int r = reader.read(bodyChars, readTotal, contentLength - readTotal);
                        if (r < 0) break;
                        readTotal += r;
                    }
                    lastBody.set(new String(bodyChars, 0, readTotal));

                    String respJson;
                    if (path.startsWith("/v1beta/models") && "GET".equals(method)) {
                        lastAuthHeader.set(headers.get("x-goog-api-key"));
                        respJson = "{\"models\":[]}";
                    } else if (path.contains(":generateContent")) {
                        lastAuthHeader.set(headers.get("x-goog-api-key"));
                        respJson = "{\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"Gemini reply about server\"}]}}]}";
                    } else if ("/v1/chat/completions".equals(path)) {
                        lastAuthHeader.set(headers.get("authorization"));
                        respJson = "{\"choices\":[{\"message\":{\"content\":\"ChatGPT reply about server\"}}]}";
                    } else if ("/v1/messages".equals(path)) {
                        lastAuthHeader.set(headers.get("x-api-key"));
                        respJson = "{\"content\":[{\"type\":\"text\",\"text\":\"Claude reply about server\"}]}";
                    } else {
                        respJson = "{}";
                    }

                    byte[] bytes = respJson.getBytes(StandardCharsets.UTF_8);
                    String httpResp = "HTTP/1.1 200 OK\r\n"
                            + "Content-Type: application/json\r\n"
                            + "Content-Length: " + bytes.length + "\r\n"
                            + "Connection: close\r\n\r\n";
                    OutputStream os = socket.getOutputStream();
                    os.write(httpResp.getBytes(StandardCharsets.UTF_8));
                    os.write(bytes);
                    os.flush();
                } catch (Exception ignored) {
                    if (!running.get()) break;
                }
            }
        });
        serverThread.setDaemon(true);
        serverThread.start();

        try {
            String baseUrl = "http://127.0.0.1:" + server.getLocalPort();
            AiChatHelper helper = new AiChatHelper(new InMemoryStore(), baseUrl, baseUrl, baseUrl);

            // Missing key returns friendly error without HTTP call
            JSONObject missingKeyRes = new JSONObject(helper.askServerQuestion("CPU?", "[]", "CPU: 10%"));
            assertFalse(missingKeyRes.getBoolean("success"));
            assertTrue(missingKeyRes.getString("error").contains("No API key configured"));

            // 1. Gemini test key & question
            helper.saveConfigFromJson("{\"provider\":\"gemini\",\"model\":\"gemini-2.5-flash\",\"apiKey\":\"gem-key-1\"}");
            JSONObject gemTest = new JSONObject(helper.testApiKey("gemini", ""));
            assertTrue(gemTest.getBoolean("success"));
            assertEquals("gem-key-1", lastAuthHeader.get());

            JSONObject gemAsk = new JSONObject(helper.askServerQuestion("How is CPU?", "[]", "CPU: 12%"));
            assertTrue(gemAsk.getBoolean("success"));
            assertEquals("Gemini reply about server", gemAsk.getString("reply"));
            assertEquals("gem-key-1", lastAuthHeader.get());
            assertTrue(lastBody.get().contains("CPU: 12%"));

            // 2. ChatGPT / OpenAI question
            helper.saveConfigFromJson("{\"provider\":\"openai\",\"model\":\"gpt-4o-mini\",\"apiKey\":\"sk-test-2\"}");
            JSONObject oaiAsk = new JSONObject(helper.askServerQuestion("How is RAM?", "[]", "RAM: 40%"));
            assertTrue(oaiAsk.getBoolean("success"));
            assertEquals("ChatGPT reply about server", oaiAsk.getString("reply"));
            assertEquals("Bearer sk-test-2", lastAuthHeader.get());
            assertEquals("/v1/chat/completions", lastPath.get());

            // 3. Claude / Anthropic question
            helper.saveConfigFromJson("{\"provider\":\"claude\",\"model\":\"claude-sonnet-4-20250514\",\"apiKey\":\"sk-ant-3\"}");
            JSONObject claudeAsk = new JSONObject(helper.askServerQuestion("How is Disk?", "[]", "Disk: 55%"));
            assertTrue(claudeAsk.getBoolean("success"));
            assertEquals("Claude reply about server", claudeAsk.getString("reply"));
            assertEquals("sk-ant-3", lastAuthHeader.get());
            assertEquals("/v1/messages", lastPath.get());
            assertTrue(claudeAsk.has("usage"));
            assertTrue(claudeAsk.getJSONObject("usage").getBoolean("estimated"));
        } finally {
            running.set(false);
            server.close();
        }
    }

    @Test
    public void calculatesTokenContextAndApproximateCostsAcrossModels() throws Exception {
        assertEquals(0L, AiChatHelper.estimateTokens(""));
        assertEquals(3L, AiChatHelper.estimateTokens("hello world!"));

        AiChatHelper.ModelPricing gemFlash = AiChatHelper.getPricingForModel("gemini", "gemini-2.5-flash");
        assertEquals(0.30d, gemFlash.inputPer1M, 0.0001d);
        assertEquals(2.50d, gemFlash.outputPer1M, 0.0001d);

        AiChatHelper.ModelPricing oaiMini = AiChatHelper.getPricingForModel("openai", "gpt-4o-mini");
        assertEquals(0.15d, oaiMini.inputPer1M, 0.0001d);
        assertEquals(0.60d, oaiMini.outputPer1M, 0.0001d);

        AiChatHelper.ModelPricing claudeSonnet = AiChatHelper.getPricingForModel("claude", "claude-sonnet-4-20250514");
        assertEquals(3.00d, claudeSonnet.inputPer1M, 0.0001d);
        assertEquals(15.00d, claudeSonnet.outputPer1M, 0.0001d);

        double cost = AiChatHelper.calculateCostUsd("openai", "gpt-4o-mini", 1_000_000L, 500_000L);
        assertEquals(0.45d, cost, 0.0001d);

        AiChatHelper helper = new AiChatHelper(new InMemoryStore());
        helper.saveConfigFromJson("{\"provider\":\"gemini\",\"model\":\"gemini-2.5-flash\",\"executionMode\":\"read_only\",\"apiKey\":\"k\"}");
        JSONObject est = new JSONObject(helper.estimateContextJson("[]", "CPU: 22%", "Check CPU", null));
        assertTrue(est.getBoolean("success"));
        assertTrue(est.getLong("contextTokens") > 50L);
        assertTrue(est.getDouble("approxInputCostUsd") > 0.0d);
    }

    @Test
    public void supportsReadOnlyAndExecutableModesWithToolLoopAndUsageSummation() throws Exception {
        List<String> executedCmds = new ArrayList<>();
        AiChatHelper.CommandExecutor mockExec = cmd -> {
            executedCmds.add(cmd);
            return "{\"success\":true,\"exitCode\":0,\"stdout\":\"up 12 days\",\"stderr\":\"\"}";
        };

        AtomicInteger reqCount = new AtomicInteger(0);
        AtomicBoolean running = new AtomicBoolean(true);
        ServerSocket server = new ServerSocket(0, 10, InetAddress.getByName("127.0.0.1"));
        Thread serverThread = new Thread(() -> {
            while (running.get()) {
                try (Socket socket = server.accept()) {
                    BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
                    String requestLine = reader.readLine();
                    if (requestLine == null || requestLine.isEmpty()) continue;
                    String path = requestLine.split(" ")[1];

                    int contentLength = 0;
                    String line;
                    while ((line = reader.readLine()) != null && !line.isEmpty()) {
                        int colon = line.indexOf(':');
                        if (colon > 0 && "content-length".equalsIgnoreCase(line.substring(0, colon).trim())) {
                            contentLength = Integer.parseInt(line.substring(colon + 1).trim());
                        }
                    }
                    char[] bodyChars = new char[contentLength];
                    int readTotal = 0;
                    while (readTotal < contentLength) {
                        int r = reader.read(bodyChars, readTotal, contentLength - readTotal);
                        if (r < 0) break;
                        readTotal += r;
                    }
                    String reqBody = new String(bodyChars, 0, readTotal);
                    int idx = reqCount.incrementAndGet();

                    String respJson;
                    if (path.contains(":generateContent")) {
                        if (reqBody.contains("functionDeclarations") && !reqBody.contains("functionResponse")) {
                            respJson = "{\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":[{\"functionCall\":{\"name\":\"execute_server_command\",\"args\":{\"command\":\"uptime\"}}}]}}],\"usageMetadata\":{\"promptTokenCount\":200,\"candidatesTokenCount\":20,\"totalTokenCount\":220}}";
                        } else {
                            respJson = "{\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":[{\"text\":\"Uptime is 12 days.\"}]}}],\"usageMetadata\":{\"promptTokenCount\":260,\"candidatesTokenCount\":15,\"totalTokenCount\":275}}";
                        }
                    } else if ("/v1/chat/completions".equals(path)) {
                        if (reqBody.contains("\"tools\"") && !reqBody.contains("\"role\":\"tool\"")) {
                            respJson = "{\"choices\":[{\"message\":{\"role\":\"assistant\",\"content\":null,\"tool_calls\":[{\"id\":\"call_1\",\"type\":\"function\",\"function\":{\"name\":\"execute_server_command\",\"arguments\":\"{\\\"command\\\":\\\"uptime\\\"}\"}}]}}],\"usage\":{\"prompt_tokens\":100,\"completion_tokens\":25,\"total_tokens\":125}}";
                        } else {
                            respJson = "{\"choices\":[{\"message\":{\"role\":\"assistant\",\"content\":\"Server has been up 12 days.\"}}],\"usage\":{\"prompt_tokens\":150,\"completion_tokens\":20,\"total_tokens\":170}}";
                        }
                    } else if ("/v1/messages".equals(path)) {
                        if (reqBody.contains("\"tools\"") && !reqBody.contains("\"tool_result\"")) {
                            respJson = "{\"content\":[{\"type\":\"tool_use\",\"id\":\"toolu_1\",\"name\":\"execute_server_command\",\"input\":{\"command\":\"uptime\"}}],\"usage\":{\"input_tokens\":300,\"output_tokens\":30}}";
                        } else {
                            respJson = "{\"content\":[{\"type\":\"text\",\"text\":\"Claude ran uptime: up 12 days.\"}],\"usage\":{\"input_tokens\":350,\"output_tokens\":25}}";
                        }
                    } else {
                        respJson = "{}";
                    }

                    byte[] bytes = respJson.getBytes(StandardCharsets.UTF_8);
                    String httpResp = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: " + bytes.length + "\r\nConnection: close\r\n\r\n";
                    OutputStream os = socket.getOutputStream();
                    os.write(httpResp.getBytes(StandardCharsets.UTF_8));
                    os.write(bytes);
                    os.flush();
                } catch (Exception ignored) {
                    if (!running.get()) break;
                }
            }
        });
        serverThread.setDaemon(true);
        serverThread.start();

        try {
            String baseUrl = "http://127.0.0.1:" + server.getLocalPort();
            AiChatHelper helper = new AiChatHelper(new InMemoryStore(), baseUrl, baseUrl, baseUrl, mockExec);

            // Default mode is read_only
            assertEquals(AiChatHelper.MODE_READ_ONLY, helper.getExecutionMode());

            // Read-only mode must NOT execute commands even with CommandExecutor wired
            helper.saveConfigFromJson("{\"provider\":\"gemini\",\"model\":\"gemini-2.5-flash\",\"apiKey\":\"gkey\",\"executionMode\":\"read_only\"}");
            JSONObject roRes = new JSONObject(helper.askServerQuestion("Check uptime", "[]", "Host: box1", "read_only"));
            assertTrue(roRes.getBoolean("success"));
            assertEquals("read_only", roRes.getString("mode"));
            assertEquals(0, roRes.getJSONArray("executedCommands").length());
            assertTrue(executedCmds.isEmpty());

            // Executable mode runs tool loop for Gemini and sums tokens across 2 calls
            helper.saveConfigFromJson("{\"provider\":\"gemini\",\"executionMode\":\"executable\"}");
            JSONObject gemExec = new JSONObject(helper.askServerQuestion("Run uptime", "[]", "Host: box1", "executable"));
            assertTrue(gemExec.getBoolean("success"));
            assertEquals("executable", gemExec.getString("mode"));
            assertEquals("Uptime is 12 days.", gemExec.getString("reply"));
            assertEquals(1, gemExec.getJSONArray("executedCommands").length());
            assertEquals("uptime", gemExec.getJSONArray("executedCommands").getJSONObject(0).getString("command"));
            assertEquals(460L, gemExec.getJSONObject("usage").getLong("inputTokens"));
            assertEquals(35L, gemExec.getJSONObject("usage").getLong("outputTokens"));
            assertEquals(495L, gemExec.getJSONObject("usage").getLong("totalTokens"));
            assertFalse(gemExec.getJSONObject("usage").getBoolean("estimated"));
            assertTrue(gemExec.getJSONObject("usage").getDouble("approxCostUsd") > 0.0d);

            // Executable mode works for OpenAI
            helper.saveConfigFromJson("{\"provider\":\"openai\",\"model\":\"gpt-4o-mini\",\"apiKey\":\"okey\",\"executionMode\":\"executable\"}");
            JSONObject oaiExec = new JSONObject(helper.askServerQuestion("Run uptime", "[]", "Host: box1", "executable"));
            assertTrue(oaiExec.getBoolean("success"));
            assertEquals("Server has been up 12 days.", oaiExec.getString("reply"));
            assertEquals(1, oaiExec.getJSONArray("executedCommands").length());
            assertEquals(250L, oaiExec.getJSONObject("usage").getLong("inputTokens"));
            assertEquals(45L, oaiExec.getJSONObject("usage").getLong("outputTokens"));

            // Executable mode works for Claude
            helper.saveConfigFromJson("{\"provider\":\"claude\",\"model\":\"claude-sonnet-4-20250514\",\"apiKey\":\"ckey\",\"executionMode\":\"executable\"}");
            JSONObject claudeExec = new JSONObject(helper.askServerQuestion("Run uptime", "[]", "Host: box1", "executable"));
            assertTrue(claudeExec.getBoolean("success"));
            assertEquals("Claude ran uptime: up 12 days.", claudeExec.getString("reply"));
            assertEquals(1, claudeExec.getJSONArray("executedCommands").length());
            assertEquals(650L, claudeExec.getJSONObject("usage").getLong("inputTokens"));
            assertEquals(55L, claudeExec.getJSONObject("usage").getLong("outputTokens"));
            assertEquals(3, executedCmds.size());
        } finally {
            running.set(false);
            server.close();
        }
    }
}

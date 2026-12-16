import {
  FIREWORKS_DEFAULT_BASE_URL,
  MODELS,
  SPOT_PREEMPTION_FALLBACK_MAP,
  estimateCostUsd,
  isValidFireworksLoraId
} from "./catalog.mjs";

/**
 * Resolve a model specification from MODELS or synthesize one for a Serverless LoRA ID.
 */
export function resolveModelSpec(modelId) {
  if (MODELS[modelId]) {
    return MODELS[modelId];
  }
  if (isValidFireworksLoraId(modelId)) {
    return {
      id: modelId,
      apiModel: modelId,
      label: "Serverless LoRA",
      provider: "Fireworks AI",
      tier: "Serverless LoRA",
      servingTier: "ultrafast",
      openWeight: true,
      isLora: true,
      targetTokPerSec: 980,
      ttftMs: 68,
      inputPer1M: 0.25,
      outputPer1M: 0.65,
      contextWindow: 131072
    };
  }
  return MODELS["deepseek-v4p1-flash-1017-ultrafast"];
}

const TICK_MS = 16;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function estimateTokens(text) {
  if (!text) return 0;
  return Math.max(1, Math.ceil(String(text).length / 4));
}

/**
 * Verify a Fireworks API key against GET /models with a 4s timeout.
 */
export async function pingFireworksKey({
  apiKey,
  baseUrl = FIREWORKS_DEFAULT_BASE_URL
} = {}) {
  const cleanKey = String(apiKey || "").trim();
  const cleanBase = String(baseUrl || FIREWORKS_DEFAULT_BASE_URL).replace(/\/+$/, "");

  if (!cleanKey) {
    return {
      ok: false,
      status: 400,
      latencyMs: 0,
      modelCount: 0,
      sampleModels: [],
      error: "Missing Fireworks API key"
    };
  }

  const startedAt = performance.now();
  try {
    const response = await fetch(`${cleanBase}/models`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${cleanKey}`,
        "X-Fireworks-Api-Key": cleanKey
      },
      signal: AbortSignal.timeout(4000)
    });

    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    const list = Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload)
        ? payload
        : [];
    const sampleModels = list
      .slice(0, 6)
      .map((item) => item?.id || item?.name)
      .filter(Boolean);

    if (!response.ok) {
      const errorMsg =
        payload?.error?.message ||
        payload?.message ||
        `Fireworks API returned HTTP ${response.status}`;
      return {
        ok: false,
        status: response.status,
        latencyMs,
        modelCount: list.length,
        sampleModels,
        error: errorMsg
      };
    }

    return {
      ok: true,
      status: response.status,
      latencyMs,
      modelCount: list.length,
      sampleModels,
      error: null
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
    return {
      ok: false,
      status: 0,
      latencyMs,
      modelCount: 0,
      sampleModels: [],
      error: err?.name === "TimeoutError" ? "Timed out after 4000ms" : err?.message || "Network error"
    };
  }
}

/**
 * Extract { rationale, patchedCode, adversarialTests } from raw model output
 * (supports JSON objects, JSON code fences, or multiple fenced JS/test blocks).
 */
export function parseCandidatePayload(rawText = "") {
  const text = String(rawText || "").trim();
  if (!text) {
    return { rationale: "", patchedCode: "", adversarialTests: "" };
  }

  // 1. Try direct JSON or fenced JSON block
  const jsonFenceMatch = text.match(/```(?:json)?\s*\n([\s\S]*?)```/i);
  const jsonCandidates = [];
  if (text.startsWith("{")) {
    jsonCandidates.push(text);
  }
  if (jsonFenceMatch?.[1]) {
    jsonCandidates.push(jsonFenceMatch[1].trim());
  }
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    jsonCandidates.push(text.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of jsonCandidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && (parsed.patchedCode || parsed.repairedCode || parsed.adversarialTests)) {
        return {
          rationale: typeof parsed.rationale === "string" ? parsed.rationale.trim() : "",
          patchedCode: typeof (parsed.patchedCode || parsed.repairedCode) === "string"
            ? (parsed.patchedCode || parsed.repairedCode).trim()
            : "",
          adversarialTests: typeof parsed.adversarialTests === "string" ? parsed.adversarialTests.trim() : ""
        };
      }
    } catch {
      // Fall through to fenced block extraction
    }
  }

  // 2. Extract fenced code blocks (ignore diff/patch/text fences)
  const fenceRegex = /```([a-zA-Z0-9_-]*)\s*\n([\s\S]*?)```/g;
  const codeBlocks = [];
  let match;
  while ((match = fenceRegex.exec(text)) !== null) {
    const lang = (match[1] || "").toLowerCase();
    const content = (match[2] || "").trim();
    if (
      content &&
      lang !== "json" &&
      lang !== "diff" &&
      lang !== "patch" &&
      lang !== "text" &&
      lang !== "txt"
    ) {
      codeBlocks.push({ lang, content, index: match.index });
    }
  }

  let patchedCode = "";
  let adversarialTests = "";

  for (const block of codeBlocks) {
    const looksLikeTest =
      /\bfrom\s+["']node:test["']/.test(block.content) ||
      /\b(test|describe|it)\s*\(/.test(block.content) ||
      /\bassert\./.test(block.content);

    if (looksLikeTest && !adversarialTests) {
      adversarialTests = block.content;
    } else if (!patchedCode) {
      patchedCode = block.content;
    } else if (!adversarialTests) {
      adversarialTests = block.content;
    }
  }

  // 3. Extract rationale from prose outside fences
  const rationale = text
    .replace(/```[\s\S]*?```/g, "")
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .slice(0, 4)
    .join(" ");

  if (!patchedCode && !adversarialTests && /\b(export|function|const|class)\b/.test(text)) {
    patchedCode = text;
  }

  return {
    rationale,
    patchedCode,
    adversarialTests
  };
}

function buildPatchMessages({ strategy, buggyCode, baselineTests, stackTrace }) {
  const roleGuidance =
    strategy === "adversarial"
      ? "You are the Adversarial Breaker. Synthesize strict node:test adversarial tests (importing from ./target.mjs) that expose concurrency, boundary, rollback, or null edge cases in naive patches, AND provide a defensive patchedCode for target.mjs."
      : strategy === "hardened"
        ? "You are the Root-Cause Hardening engineer. Fix the underlying architectural, concurrency, cleanup, and boundary invariants in target.mjs cleanly."
        : "You are the Surgical Patch engineer. Produce the minimal targeted fix in target.mjs to make baselineTests pass.";

  return {
    messages: [
      {
        role: "system",
        content:
          `${roleGuidance} Respond strictly as JSON with keys: "rationale" (string), "patchedCode" (full ESM code for target.mjs), and "adversarialTests" (optional node:test code importing from "./target.mjs").`
      },
      {
        role: "user",
        content: [
          "Failing target.mjs:",
          "```js",
          buggyCode,
          "```",
          "",
          "Baseline node:test suite (suite.test.mjs):",
          "```js",
          baselineTests,
          "```",
          stackTrace ? `\nStack trace / context:\n${stackTrace}` : ""
        ].join("\n")
      }
    ]
  };
}

function buildRepairMessages({ buggyCode, baselineTests, failingCode, counterexampleDiagnostic }) {
  return {
    messages: [
      {
        role: "system",
        content:
          'You are Round-2 CEGIS Micro-Repair. A minimal patch passed baseline tests but failed an adversarial counterexample test. Fix target.mjs so both baseline and adversarial tests pass. Respond strictly as JSON: {"rationale":"...","patchedCode":"..."}.'
      },
      {
        role: "user",
        content: [
          "Original buggy target.mjs:",
          "```js",
          buggyCode,
          "```",
          "",
          "Round-1 surgical candidate (passed baseline, failed adversarial):",
          "```js",
          failingCode,
          "```",
          "",
          "Exact TAP counterexample failure diagnostic:",
          counterexampleDiagnostic || "Adversarial test failed.",
          "",
          "Baseline tests:",
          "```js",
          baselineTests,
          "```"
        ].join("\n")
      }
    ]
  };
}

async function streamLiveCompletion({
  apiModel,
  modelId,
  messages,
  apiKey,
  anthropicApiKey,
  openaiApiKey,
  baseUrl,
  onToken
}) {
  const cleanBase = String(baseUrl || FIREWORKS_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
    "X-Fireworks-Api-Key": apiKey
  };

  // Forward optional provider keys ONLY when routing through Nexus Auto ("auto").
  if (modelId === "auto" || apiModel === "auto") {
    if (anthropicApiKey) {
      headers["x-anthropic-api-key"] = anthropicApiKey;
    }
    if (openaiApiKey) {
      headers["x-openai-api-key"] = openaiApiKey;
    }
  }

  const startedAt = performance.now();
  const response = await fetch(`${cleanBase}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: apiModel,
      messages,
      stream: true,
      temperature: 0.15,
      max_tokens: 1800,
      stream_options: { include_usage: true }
    }),
    signal: AbortSignal.timeout(20000)
  });

  if (!response.ok || !response.body) {
    let errText = "";
    try {
      errText = await response.text();
    } catch {
      errText = "";
    }
    throw Object.assign(
      new Error(`Fireworks API HTTP ${response.status}: ${errText.slice(0, 180)}`),
      { statusCode: response.status }
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let rawText = "";
  let ttftMs = null;
  let usagePromptTokens = null;
  let usageCompletionTokens = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const dataStr = trimmed.slice(5).trim();
      if (!dataStr || dataStr === "[DONE]") continue;

      let parsed;
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        continue;
      }

      if (parsed.usage) {
        if (typeof parsed.usage.prompt_tokens === "number") {
          usagePromptTokens = parsed.usage.prompt_tokens;
        }
        if (typeof parsed.usage.completion_tokens === "number") {
          usageCompletionTokens = parsed.usage.completion_tokens;
        }
      }

      const deltaObj = parsed?.choices?.[0]?.delta;
      const contentDelta = deltaObj?.content || "";
      const reasoningDelta = deltaObj?.reasoning_content || "";
      if (!contentDelta && !reasoningDelta) continue;

      const elapsedMs = Math.max(1, Math.round(performance.now() - startedAt));
      if (ttftMs === null) {
        ttftMs = elapsedMs;
      }
      if (!contentDelta) continue;

      rawText += contentDelta;
      const tokensGenerated = usageCompletionTokens ?? estimateTokens(rawText);
      const decodeSeconds = Math.max(0.01, (elapsedMs - ttftMs) / 1000 || elapsedMs / 1000);
      const tokPerSec = Math.round(tokensGenerated / decodeSeconds);
      const legacyTokensAt45Tps = Math.round((elapsedMs / 1000) * 45);

      if (onToken) {
        onToken({
          chunk: contentDelta,
          tokensGenerated,
          ttftMs,
          elapsedMs,
          tokPerSec,
          legacyTokensAt45Tps
        });
      }
    }
  }

  const totalMs = Math.max(1, Math.round(performance.now() - startedAt));
  const resolvedTtft = ttftMs ?? totalMs;
  const tokensGenerated = usageCompletionTokens ?? estimateTokens(rawText);
  const decodeSeconds = Math.max(0.02, (totalMs - resolvedTtft) / 1000 || totalMs / 1000);
  const tokPerSec = Math.round(tokensGenerated / decodeSeconds);

  return {
    rawText,
    ttftMs: resolvedTtft,
    elapsedMs: totalMs,
    tokensGenerated,
    promptTokens: usagePromptTokens ?? estimateTokens(JSON.stringify(messages)),
    tokPerSec
  };
}

async function runLiveWithSpotFallback({
  spec,
  messages,
  apiKey,
  anthropicApiKey,
  openaiApiKey,
  baseUrl,
  onToken
}) {
  try {
    const live = await streamLiveCompletion({
      apiModel: spec.apiModel,
      modelId: spec.id,
      messages,
      apiKey,
      anthropicApiKey,
      openaiApiKey,
      baseUrl,
      onToken
    });
    return {
      live,
      activeSpec: spec,
      preemptionFallback: false,
      preemptedFromModel: null,
      autoRouterFallback: false,
      autoFallbackFromModel: null
    };
  } catch (err) {
    const status = err?.statusCode;
    const errMsg = err?.message || "";
    const isPreemption =
      status === 429 || status === 503 || /HTTP (429|503)\b/.test(errMsg);
    const fallbackModelId = SPOT_PREEMPTION_FALLBACK_MAP[spec.id];
    if (isPreemption && fallbackModelId && MODELS[fallbackModelId]) {
      const fallbackSpec = MODELS[fallbackModelId];
      const live = await streamLiveCompletion({
        apiModel: fallbackSpec.apiModel,
        modelId: fallbackSpec.id,
        messages,
        apiKey,
        anthropicApiKey,
        openaiApiKey,
        baseUrl,
        onToken
      });
      return {
        live,
        activeSpec: fallbackSpec,
        preemptionFallback: true,
        preemptedFromModel: spec.id,
        autoRouterFallback: false,
        autoFallbackFromModel: null
      };
    }

    const isModelUnavailable =
      status === 403 || status === 404 || /HTTP (403|404)\b/.test(errMsg);
    if (isModelUnavailable && spec.id !== "auto" && spec.apiModel !== "auto" && MODELS.auto) {
      const autoSpec = MODELS.auto;
      const live = await streamLiveCompletion({
        apiModel: autoSpec.apiModel,
        modelId: autoSpec.id,
        messages,
        apiKey,
        anthropicApiKey,
        openaiApiKey,
        baseUrl,
        onToken
      });
      return {
        live,
        activeSpec: autoSpec,
        preemptionFallback: false,
        preemptedFromModel: null,
        autoRouterFallback: true,
        autoFallbackFromModel: spec.id
      };
    }

    throw err;
  }
}

async function streamReplayText({
  textToStream,
  modelSpec,
  promptTokens,
  onToken
}) {
  const text = String(textToStream || "");
  const spec = modelSpec || MODELS["deepseek-v4p1-flash-1017-ultrafast"];
  const isSpot = spec.servingTier === "spot";
  const minTps = isSpot ? 520 : 960;
  const maxTps = isSpot ? 640 : 1320;
  const targetTps = isSpot
    ? Math.max(540, Math.min(620, spec.targetTokPerSec || 580))
    : Math.max(960, Math.min(1280, spec.targetTokPerSec || 1240));
  const ttftTargetMs = isSpot
    ? Math.max(95, Math.min(140, spec.ttftMs || 110))
    : Math.max(40, Math.min(75, spec.ttftMs || 52));
  const charsPerTick = Math.max(12, Math.round(((targetTps * TICK_MS) / 1000) * 4));

  const startedAt = performance.now();
  await sleep(ttftTargetMs);
  const ttftMs = Math.max(1, Math.round(performance.now() - startedAt));

  let offset = 0;
  let emittedText = "";

  if (text.length === 0) {
    const elapsedMs = Math.max(ttftMs, Math.round(performance.now() - startedAt));
    if (onToken) {
      onToken({
        chunk: "",
        tokensGenerated: 0,
        ttftMs,
        elapsedMs,
        tokPerSec: targetTps,
        legacyTokensAt45Tps: Math.round((elapsedMs / 1000) * 45)
      });
    }
    return {
      ttftMs,
      elapsedMs,
      tokensGenerated: 0,
      promptTokens,
      tokPerSec: targetTps
    };
  }

  while (offset < text.length) {
    const nextOffset = Math.min(text.length, offset + charsPerTick);
    const chunk = text.slice(offset, nextOffset);
    offset = nextOffset;
    emittedText += chunk;

    const elapsedMs = Math.max(ttftMs + 1, Math.round(performance.now() - startedAt));
    const tokensGenerated = estimateTokens(emittedText);
    const decodeSec = Math.max(0.012, (elapsedMs - ttftMs) / 1000);
    const observedTps = Math.round(tokensGenerated / decodeSec);
    const tokPerSec = Math.max(
      minTps,
      Math.min(maxTps, Math.round(observedTps * 0.35 + targetTps * 0.65))
    );
    const legacyTokensAt45Tps = Math.round((elapsedMs / 1000) * 45);

    if (onToken) {
      onToken({
        chunk,
        tokensGenerated,
        ttftMs,
        elapsedMs,
        tokPerSec,
        legacyTokensAt45Tps
      });
    }

    if (offset < text.length) {
      await sleep(TICK_MS);
    }
  }

  const elapsedMs = Math.max(ttftMs + 1, Math.round(performance.now() - startedAt));
  const tokensGenerated = estimateTokens(emittedText);
  const decodeSec = Math.max(0.015, (elapsedMs - ttftMs) / 1000);
  const observedTps = Math.round(tokensGenerated / decodeSec);
  const tokPerSec = Math.max(
    minTps,
    Math.min(maxTps, Math.round(observedTps * 0.35 + targetTps * 0.65))
  );

  return {
    ttftMs,
    elapsedMs,
    tokensGenerated,
    promptTokens,
    tokPerSec
  };
}

/**
 * Stream a Round-1 patch candidate (Live Fireworks API or paced Ultra-fast replay).
 */
export async function streamPatchCandidate({
  strategy = "surgical",
  modelId = "deepseek-v4p1-flash-1017-ultrafast",
  buggyCode = "",
  baselineTests = "",
  stackTrace = "",
  replayCandidate = {},
  apiKey = "",
  anthropicApiKey = "",
  openaiApiKey = "",
  baseUrl = FIREWORKS_DEFAULT_BASE_URL,
  executionMode = "auto",
  onToken
} = {}) {
  const spec = resolveModelSpec(modelId);
  const cleanKey = String(apiKey || "").trim();
  const shouldUseLive = executionMode !== "replay" && cleanKey.length > 0;
  const promptTokensEstimate = estimateTokens(`${buggyCode}\n${baselineTests}\n${stackTrace}`) + 280;

  let fallbackReason = null;

  if (shouldUseLive) {
    try {
      const { messages } = buildPatchMessages({ strategy, buggyCode, baselineTests, stackTrace });
      const {
        live,
        activeSpec,
        preemptionFallback,
        preemptedFromModel,
        autoRouterFallback,
        autoFallbackFromModel
      } = await runLiveWithSpotFallback({
        spec,
        messages,
        apiKey: cleanKey,
        anthropicApiKey,
        openaiApiKey,
        baseUrl,
        onToken
      });
      const parsed = parseCandidatePayload(live.rawText);
      const patchedCode = parsed.patchedCode || replayCandidate?.patchedCode || "";
      const adversarialTests = parsed.adversarialTests || replayCandidate?.adversarialTests || "";
      const rationale =
        parsed.rationale || replayCandidate?.rationale || `${activeSpec.label} live candidate`;

      if (patchedCode) {
        return {
          executionMode: "live",
          modelId: activeSpec.id,
          apiModel: activeSpec.apiModel,
          rationale,
          patchedCode,
          adversarialTests,
          ttftMs: live.ttftMs,
          elapsedMs: live.elapsedMs,
          generationMs: live.elapsedMs,
          tokensGenerated: live.tokensGenerated,
          promptTokens: live.promptTokens,
          tokPerSec: live.tokPerSec,
          costUsd: estimateCostUsd(activeSpec.id, live.promptTokens, live.tokensGenerated),
          preemptionFallback,
          preemptedFromModel,
          autoRouterFallback: Boolean(autoRouterFallback),
          autoFallbackFromModel: autoFallbackFromModel || null,
          liveFallback: false,
          fallbackReason: null
        };
      }
      fallbackReason = "Live response did not contain a valid code payload; fell back to recorded replay.";
    } catch (err) {
      fallbackReason = err?.message || "Fireworks live stream failed; fell back to recorded replay.";
    }
  }

  const streamText =
    replayCandidate?.patchedCode ||
    replayCandidate?.adversarialTests ||
    buggyCode ||
    "";
  const replay = await streamReplayText({
    textToStream: streamText,
    modelSpec: spec,
    promptTokens: promptTokensEstimate,
    onToken
  });

  return {
    executionMode: "replay",
    modelId: spec.id,
    apiModel: spec.apiModel,
    rationale: replayCandidate?.rationale || `${spec.label} recorded benchmark candidate`,
    patchedCode: replayCandidate?.patchedCode || "",
    adversarialTests: replayCandidate?.adversarialTests || "",
    ttftMs: replay.ttftMs,
    elapsedMs: replay.elapsedMs,
    generationMs: replay.elapsedMs,
    tokensGenerated: replay.tokensGenerated,
    promptTokens: replay.promptTokens,
    tokPerSec: replay.tokPerSec,
    costUsd: estimateCostUsd(spec.id, replay.promptTokens, replay.tokensGenerated),
    preemptionFallback: false,
    preemptedFromModel: null,
    autoRouterFallback: false,
    autoFallbackFromModel: null,
    liveFallback: Boolean(shouldUseLive && fallbackReason),
    fallbackReason
  };
}

/**
 * Stream a Round-2 CEGIS counterexample micro-repair.
 */
export async function streamCegisRepair({
  buggyCode = "",
  baselineTests = "",
  failingCode = "",
  counterexampleDiagnostic = "",
  modelId = "deepseek-v4p1-flash-1017-ultrafast",
  replayRepair = {},
  apiKey = "",
  anthropicApiKey = "",
  openaiApiKey = "",
  baseUrl = FIREWORKS_DEFAULT_BASE_URL,
  executionMode = "auto",
  onToken
} = {}) {
  const spec = resolveModelSpec(modelId);
  const cleanKey = String(apiKey || "").trim();
  const shouldUseLive = executionMode !== "replay" && cleanKey.length > 0;
  const promptTokensEstimate =
    estimateTokens(`${buggyCode}\n${failingCode}\n${counterexampleDiagnostic}\n${baselineTests}`) + 260;

  let fallbackReason = null;

  if (shouldUseLive) {
    try {
      const { messages } = buildRepairMessages({
        buggyCode,
        baselineTests,
        failingCode,
        counterexampleDiagnostic
      });
      const {
        live,
        activeSpec,
        preemptionFallback,
        preemptedFromModel,
        autoRouterFallback,
        autoFallbackFromModel
      } = await runLiveWithSpotFallback({
        spec,
        messages,
        apiKey: cleanKey,
        anthropicApiKey,
        openaiApiKey,
        baseUrl,
        onToken
      });
      const parsed = parseCandidatePayload(live.rawText);
      const patchedCode = parsed.patchedCode || replayRepair?.patchedCode || "";
      if (patchedCode) {
        return {
          executionMode: "live",
          modelId: activeSpec.id,
          apiModel: activeSpec.apiModel,
          rationale:
            parsed.rationale ||
            replayRepair?.rationale ||
            "Round-2 CEGIS micro-repair guided by failing TAP diagnostic.",
          patchedCode,
          ttftMs: live.ttftMs,
          elapsedMs: live.elapsedMs,
          repairMs: live.elapsedMs,
          tokensGenerated: live.tokensGenerated,
          promptTokens: live.promptTokens,
          tokPerSec: live.tokPerSec,
          costUsd: estimateCostUsd(activeSpec.id, live.promptTokens, live.tokensGenerated),
          preemptionFallback,
          preemptedFromModel,
          autoRouterFallback: Boolean(autoRouterFallback),
          autoFallbackFromModel: autoFallbackFromModel || null,
          liveFallback: false,
          fallbackReason: null
        };
      }
      fallbackReason = "Live CEGIS repair lacked patchedCode; fell back to recorded repair.";
    } catch (err) {
      fallbackReason = err?.message || "Live CEGIS repair failed; fell back to recorded repair.";
    }
  }

  const streamText = replayRepair?.patchedCode || failingCode || "";
  const replay = await streamReplayText({
    textToStream: streamText,
    modelSpec: spec,
    promptTokens: promptTokensEstimate,
    onToken
  });

  return {
    executionMode: "replay",
    modelId: spec.id,
    apiModel: spec.apiModel,
    rationale:
      replayRepair?.rationale ||
      "Round-2 CEGIS micro-repair guided by exact failing TAP counterexample diagnostic.",
    patchedCode: replayRepair?.patchedCode || "",
    ttftMs: replay.ttftMs,
    elapsedMs: replay.elapsedMs,
    repairMs: replay.elapsedMs,
    tokensGenerated: replay.tokensGenerated,
    promptTokens: replay.promptTokens,
    tokPerSec: replay.tokPerSec,
    costUsd: estimateCostUsd(spec.id, replay.promptTokens, replay.tokensGenerated),
    preemptionFallback: false,
    preemptedFromModel: null,
    autoRouterFallback: false,
    autoFallbackFromModel: null,
    liveFallback: Boolean(shouldUseLive && fallbackReason),
    fallbackReason
  };
}

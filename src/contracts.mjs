/**
 * Shared contracts for Flashpoint: Fireworks Nexus model catalog,
 * CEGIS strategy lanes, virtual OpenAI gateway model IDs, and cost estimation.
 */

export const FIREWORKS_DEFAULT_BASE_URL = "https://api.fireworks.ai/inference/v1";

export const VIRTUAL_GATEWAY_MODELS = Object.freeze([
  Object.freeze({
    id: "flashpoint/cegis-ultrafast",
    routingMode: "open-weight",
    description: "2-round CEGIS speculative verification across Fireworks open-weight Ultra-fast routers."
  }),
  Object.freeze({
    id: "flashpoint/nexus-auto",
    routingMode: "nexus-auto",
    description: "2-round CEGIS speculative verification combining Fireworks Nexus Auto and Ultra-fast routers."
  }),
  Object.freeze({
    id: "flashpoint/cegis-spot",
    routingMode: "open-weight",
    servingTier: "spot",
    description: "2-round CEGIS verification using Fireworks 50%-off Spot routers for discounted background CI."
  })
]);

export const MODELS = Object.freeze({
  "deepseek-v4p1-flash-1017-ultrafast": Object.freeze({
    id: "deepseek-v4p1-flash-1017-ultrafast",
    apiModel: "accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast",
    label: "DeepSeek V4.1 Flash Ultra-fast",
    provider: "Fireworks AI",
    tier: "Ultra-fast",
    openWeight: true,
    targetTokPerSec: 1240,
    ttftMs: 48,
    inputPer1M: 0.25,
    outputPer1M: 0.65,
    contextWindow: 131072
  }),
  "kimi-k3p1-pro-ultrafast": Object.freeze({
    id: "kimi-k3p1-pro-ultrafast",
    apiModel: "accounts/fireworks/routers/kimi-k3p1-pro-ultrafast",
    label: "Kimi K3.1 Pro Ultra-fast",
    provider: "Fireworks AI",
    tier: "Ultra-fast Preview",
    openWeight: true,
    targetTokPerSec: 1180,
    ttftMs: 56,
    inputPer1M: 0.45,
    outputPer1M: 1.25,
    contextWindow: 131072
  }),
  "glm-fast-latest": Object.freeze({
    id: "glm-fast-latest",
    apiModel: "accounts/fireworks/routers/glm-fast-latest",
    label: "GLM Fast Latest",
    provider: "Fireworks AI",
    tier: "Fast Router",
    openWeight: true,
    targetTokPerSec: 960,
    ttftMs: 62,
    inputPer1M: 0.30,
    outputPer1M: 0.90,
    contextWindow: 131072
  }),
  "deepseek-flash-latest": Object.freeze({
    id: "deepseek-flash-latest",
    apiModel: "accounts/fireworks/routers/deepseek-flash-latest",
    label: "DeepSeek Flash Latest",
    provider: "Fireworks AI",
    tier: "Fast Router",
    openWeight: true,
    targetTokPerSec: 890,
    ttftMs: 64,
    inputPer1M: 0.20,
    outputPer1M: 0.55,
    contextWindow: 131072
  }),
  "deepseek-v4p1-flash-1017-us-spot": Object.freeze({
    id: "deepseek-v4p1-flash-1017-us-spot",
    apiModel: "accounts/fireworks/routers/deepseek-v4p1-flash-1017-us-spot",
    label: "DeepSeek V4.1 Flash (US Spot 50% off)",
    provider: "Fireworks AI",
    tier: "Spot (50% off)",
    servingTier: "spot",
    openWeight: true,
    targetTokPerSec: 620,
    ttftMs: 110,
    inputPer1M: 0.10,
    outputPer1M: 0.28,
    contextWindow: 131072
  }),
  "kimi-k3p1-pro-us-spot": Object.freeze({
    id: "kimi-k3p1-pro-us-spot",
    apiModel: "accounts/fireworks/routers/kimi-k3p1-pro-us-spot",
    label: "Kimi K3.1 Pro (US Spot 50% off)",
    provider: "Fireworks AI",
    tier: "Spot (50% off)",
    servingTier: "spot",
    openWeight: true,
    targetTokPerSec: 540,
    ttftMs: 125,
    inputPer1M: 0.18,
    outputPer1M: 0.52,
    contextWindow: 131072
  }),
  "glm-5p3-us-spot": Object.freeze({
    id: "glm-5p3-us-spot",
    apiModel: "accounts/fireworks/routers/glm-5p3-us-spot",
    label: "GLM 5.3 (US Spot 50% off)",
    provider: "Fireworks AI",
    tier: "Spot (50% off)",
    servingTier: "spot",
    openWeight: true,
    targetTokPerSec: 580,
    ttftMs: 120,
    inputPer1M: 0.12,
    outputPer1M: 0.36,
    contextWindow: 131072
  }),
  auto: Object.freeze({
    id: "auto",
    apiModel: "auto",
    label: "Fireworks Nexus Auto",
    provider: "Fireworks Nexus",
    tier: "Smart Router",
    openWeight: false,
    targetTokPerSec: 780,
    ttftMs: 74,
    inputPer1M: 0.85,
    outputPer1M: 2.40,
    contextWindow: 200000
  }),
  "frontier-45tps": Object.freeze({
    id: "frontier-45tps",
    apiModel: "frontier-closed-baseline",
    label: "Legacy Closed Frontier (45 tok/s)",
    provider: "Closed Baseline",
    tier: "Standard",
    openWeight: false,
    targetTokPerSec: 45,
    ttftMs: 620,
    inputPer1M: 3.00,
    outputPer1M: 15.00,
    contextWindow: 200000
  })
});

export const STRATEGIES = Object.freeze({
  surgical: Object.freeze({
    id: "surgical",
    label: "Surgical minimal fix",
    shortLabel: "Surgical",
    role: "Minimal diff patch targeting the immediate failure mode",
    defaultModel: "deepseek-v4p1-flash-1017-ultrafast"
  }),
  hardened: Object.freeze({
    id: "hardened",
    label: "Root-cause & rollback hardening",
    shortLabel: "Hardened",
    role: "Deep concurrency, cleanup, and invariant repair",
    defaultModel: "kimi-k3p1-pro-ultrafast",
    nexusAutoModel: "auto"
  }),
  adversarial: Object.freeze({
    id: "adversarial",
    label: "Adversarial breaker & defensive guard",
    shortLabel: "Breaker",
    role: "Synthesizes counterexample tests to break naive patches + defensive fix",
    defaultModel: "glm-fast-latest"
  }),
  cegis_repair: Object.freeze({
    id: "cegis_repair",
    label: "CEGIS Round-2 counterexample repair",
    shortLabel: "CEGIS R2",
    role: "Feeds exact failing TAP counterexample back to Ultra-fast for micro-repair",
    defaultModel: "deepseek-v4p1-flash-1017-ultrafast"
  })
});

export const SPOT_PREEMPTION_FALLBACK_MAP = Object.freeze({
  "deepseek-v4p1-flash-1017-us-spot": "deepseek-v4p1-flash-1017-ultrafast",
  "kimi-k3p1-pro-us-spot": "kimi-k3p1-pro-ultrafast",
  "glm-5p3-us-spot": "glm-fast-latest"
});

const FIREWORKS_LORA_ID_REGEX = /^accounts\/[a-zA-Z0-9_-]+\/models\/[a-zA-Z0-9._-]+$/;

const SERVERLESS_LORA_RATE = Object.freeze({
  inputPer1M: 0.25,
  outputPer1M: 0.65
});

/**
 * Validate a Fireworks No-GPU Serverless LoRA adapter identifier (`accounts/{acct}/models/{lora}`).
 */
export function isValidFireworksLoraId(id) {
  return typeof id === "string" && FIREWORKS_LORA_ID_REGEX.test(id);
}

/**
 * Estimate inference cost in USD for a model ID and token counts.
 */
export function estimateCostUsd(modelId, promptTokens = 0, completionTokens = 0) {
  const spec = isValidFireworksLoraId(modelId)
    ? SERVERLESS_LORA_RATE
    : MODELS[modelId] || MODELS["deepseek-v4p1-flash-1017-ultrafast"];
  const inputCost = (Math.max(0, promptTokens) / 1_000_000) * spec.inputPer1M;
  const outputCost = (Math.max(0, completionTokens) / 1_000_000) * spec.outputPer1M;
  return Number((inputCost + outputCost).toFixed(6));
}

/**
 * Estimate wall-clock latency (ms) and cost (USD) of a 45 tok/s closed frontier baseline
 * generating the same causal token path.
 */
export function estimateFrontierBaseline({
  promptTokens = 1800,
  completionTokens = 1200,
  causalCompletionTokens = completionTokens,
  causalRounds = 2
} = {}) {
  const baseline = MODELS["frontier-45tps"];
  const generationMs = Math.round(
    causalRounds * baseline.ttftMs + (Math.max(1, causalCompletionTokens) / baseline.targetTokPerSec) * 1000
  );
  const costUsd = estimateCostUsd("frontier-45tps", promptTokens, completionTokens);
  return {
    modelId: baseline.id,
    label: baseline.label,
    targetTokPerSec: baseline.targetTokPerSec,
    wallMs: generationMs,
    costUsd
  };
}

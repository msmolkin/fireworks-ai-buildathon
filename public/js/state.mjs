export const CUSTOM_SCENARIO_STARTER = {
  id: "custom",
  title: "Custom module & test",
  domain: "Editable ESM",
  severity: "P2",
  summary: "Editable 22-line tiered discount module with an inclusive boundary bug (subtotal > 100 vs >= 100).",
  stackTrace: [
    "AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:",
    "  actual: { tier: 'standard', rate: 0, discount: 0, total: 100 }",
    "  expected: { tier: 'silver', rate: 0.15, discount: 15, total: 85 }",
    "    at TestContext.<anonymous> (suite.test.mjs:11:10)"
  ].join("\n"),
  buggyCode: [
    "/**",
    " * Compute tiered order discount for cart checkout.",
    " * Gold: >= 250 (20% off), Silver: >= 100 (15% off), Standard: < 100 (0% off).",
    " */",
    "export function calculateTierDiscount(subtotal = 0, vipBonus = false) {",
    "  if (typeof subtotal !== \"number\" || Number.isNaN(subtotal) || subtotal < 0) {",
    "    throw new RangeError(\"subtotal must be a non-negative number\");",
    "  }",
    "  let rate = 0;",
    "  let tier = \"standard\";",
    "  if (subtotal >= 250) {",
    "    rate = 0.2;",
    "    tier = \"gold\";",
    "  } else if (subtotal > 100) {",
    "    rate = 0.15;",
    "    tier = \"silver\";",
    "  }",
    "",
    "  const effectiveRate = vipBonus && rate > 0 ? rate + 0.05 : rate;",
    "  const discount = Number((subtotal * effectiveRate).toFixed(2));",
    "  return { tier, rate: effectiveRate, discount, total: Number((subtotal - discount).toFixed(2)) };",
    "}"
  ].join("\n"),
  baselineTests: [
    "import test from \"node:test\";",
    "import assert from \"node:assert/strict\";",
    "import { calculateTierDiscount } from \"./target.mjs\";",
    "",
    "test(\"standard and gold tiers compute expected totals\", () => {",
    "  assert.deepEqual(calculateTierDiscount(80), { tier: \"standard\", rate: 0, discount: 0, total: 80 });",
    "  assert.deepEqual(calculateTierDiscount(250), { tier: \"gold\", rate: 0.2, discount: 50, total: 200 });",
    "});",
    "",
    "test(\"silver tier applies at exact 100 boundary\", () => {",
    "  assert.deepEqual(calculateTierDiscount(100), { tier: \"silver\", rate: 0.15, discount: 15, total: 85 });",
    "});",
    "",
    "test(\"vip bonus stacks on silver tier at 100 boundary\", () => {",
    "  assert.deepEqual(calculateTierDiscount(100, true), { tier: \"silver\", rate: 0.2, discount: 20, total: 80 });",
    "});"
  ].join("\n")
};

export const TOUR_STEPS = [
  {
    id: "baseline",
    title: "Reproduce baseline failure",
    body: "Run the baseline node:test suite in the isolated TAP sandbox to confirm the incident failure before racing fixes.",
    actionLabel: "Run baseline"
  },
  {
    id: "race",
    title: "Race 3 Ultra-fast lanes",
    body: "Fan out Surgical, Hardened, and Adversarial Breaker streams in parallel at 1,200+ tok/s against a live 45 tok/s comparator.",
    actionLabel: "Race CEGIS patches"
  },
  {
    id: "cegis",
    title: "Inspect counterexample & Round 2 repair",
    body: "Review the Round 1 adversarial counterexample caught in TAP and how CEGIS Round 2 repaired the surgical patch to 100% green.",
    actionLabel: "Open TAP log"
  },
  {
    id: "gateway",
    title: "Test /v1 gateway & Nexus CLI",
    body: "Invoke POST /v1/chat/completions or /v1/messages to inspect x-flashpoint-* headers, SHA-256 attestation, and Nexus configs.",
    actionLabel: "Test /v1 gateway"
  }
];

const LORA_ID_REGEX = /^accounts\/[a-zA-Z0-9_-]+\/models\/[a-zA-Z0-9._-]+$/;

export function isValidFireworksLoraId(id) {
  return LORA_ID_REGEX.test(String(id || "").trim());
}

export function createDefaultLanes(
  routingMode = "open-weight",
  servingTier = "ultrafast",
  loraModel = ""
) {
  const isSpot = servingTier === "spot";
  const cleanLora = isValidFireworksLoraId(loraModel) ? String(loraModel).trim() : "";
  const surgicalModel =
    cleanLora || (isSpot ? "deepseek-v4p1-flash-1017-us-spot" : "deepseek-v4p1-flash-1017-ultrafast");
  const hardenedModel =
    routingMode === "nexus-auto"
      ? "auto"
      : isSpot
        ? "kimi-k3p1-pro-us-spot"
        : "kimi-k3p1-pro-ultrafast";
  const adversarialModel = isSpot ? "glm-5p3-us-spot" : "glm-fast-latest";

  return {
    surgical: {
      strategy: "surgical",
      label: "Surgical minimal fix",
      modelId: surgicalModel,
      isLora: Boolean(cleanLora),
      status: "idle",
      tokensGenerated: 0,
      tokPerSec: 0,
      ttftMs: 0,
      elapsedMs: 0,
      streamPreview: "",
      patchedCode: "",
      repairedCode: "",
      diff: null,
      passedBaseline: null,
      passedAdversarial: null,
      passedAll: null,
      totalTestsPassed: 0,
      totalTestsRun: 0,
      baselineResult: null,
      adversarialResult: null,
      costUsd: 0,
      rationale: "",
      fallbackReason: ""
    },
    hardened: {
      strategy: "hardened",
      label: "Root-cause & rollback hardening",
      modelId: hardenedModel,
      status: "idle",
      tokensGenerated: 0,
      tokPerSec: 0,
      ttftMs: 0,
      elapsedMs: 0,
      streamPreview: "",
      patchedCode: "",
      repairedCode: "",
      diff: null,
      passedBaseline: null,
      passedAdversarial: null,
      passedAll: null,
      totalTestsPassed: 0,
      totalTestsRun: 0,
      baselineResult: null,
      adversarialResult: null,
      costUsd: 0,
      rationale: "",
      fallbackReason: ""
    },
    adversarial: {
      strategy: "adversarial",
      label: "Adversarial breaker",
      modelId: adversarialModel,
      status: "idle",
      tokensGenerated: 0,
      tokPerSec: 0,
      ttftMs: 0,
      elapsedMs: 0,
      streamPreview: "",
      patchedCode: "",
      repairedCode: "",
      diff: null,
      passedBaseline: null,
      passedAdversarial: null,
      passedAll: null,
      totalTestsPassed: 0,
      totalTestsRun: 0,
      baselineResult: null,
      adversarialResult: null,
      costUsd: 0,
      rationale: "",
      fallbackReason: ""
    }
  };
}

const NEXUS_AUTO_ESCALATION_THRESHOLD = 70;

const LOCAL_MODEL_PRICING = {
  "deepseek-v4p1-flash-1017-ultrafast": { inputPer1M: 0.25, outputPer1M: 0.65 },
  "kimi-k3p1-pro-ultrafast": { inputPer1M: 0.45, outputPer1M: 1.25 },
  "glm-fast-latest": { inputPer1M: 0.30, outputPer1M: 0.90 },
  "deepseek-v4p1-flash-1017-us-spot": { inputPer1M: 0.10, outputPer1M: 0.28 },
  "kimi-k3p1-pro-us-spot": { inputPer1M: 0.18, outputPer1M: 0.52 },
  "glm-5p3-us-spot": { inputPer1M: 0.12, outputPer1M: 0.36 },
  auto: { inputPer1M: 0.85, outputPer1M: 2.40 },
  "frontier-45tps": { inputPer1M: 3.00, outputPer1M: 15.00 }
};

function estimateLocalCostUsd(modelId, promptTokens = 0, completionTokens = 0) {
  const spec = isValidFireworksLoraId(modelId)
    ? { inputPer1M: 0.25, outputPer1M: 0.65 }
    : LOCAL_MODEL_PRICING[modelId] || LOCAL_MODEL_PRICING["deepseek-v4p1-flash-1017-ultrafast"];
  const inputCost = (Math.max(0, promptTokens) / 1_000_000) * spec.inputPer1M;
  const outputCost = (Math.max(0, completionTokens) / 1_000_000) * spec.outputPer1M;
  return Number((inputCost + outputCost).toFixed(6));
}

const LOCAL_SIGNAL_RULES = [
  { id: "async-concurrency", pattern: /\b(async|await|Promise|setTimeout|setInterval|queueMicrotask)\b/ },
  { id: "shared-state-synchronization", pattern: /\b(Map|Set|WeakMap|lock|inflight|mutex|semaphore|queue)\b/i },
  { id: "sql-query-construction", pattern: /\b(SELECT|INSERT|UPDATE|DELETE|WHERE|SQL|NULL|IN\s*\()\b/i },
  { id: "streaming-boundary-parsing", pattern: /\b(stream|chunk|buffer|split|SSE|Readable|Transform|decoder)\b/i },
  { id: "temporal-clock-sensitivity", pattern: /\b(Date\.now|performance\.now|timeout|TTL|rate|bucket|clock|drift)\b/i },
  { id: "error-rollback-paths", pattern: /\b(try|catch|finally|throw|reject|Error)\b/ }
];

export function estimateLocalRoutePreview(
  code = "",
  tests = "",
  stackTrace = "",
  routingMode = "open-weight",
  servingTier = "ultrafast",
  loraModel = ""
) {
  const normalizedMode = routingMode === "nexus-auto" ? "nexus-auto" : "open-weight";
  const normalizedTier = servingTier === "spot" ? "spot" : "ultrafast";
  const cleanLora = isValidFireworksLoraId(loraModel) ? String(loraModel).trim() : "";
  const src = String(code || "");
  const testSrc = String(tests || "");
  const trace = String(stackTrace || "");
  const combined = `${src}\n${trace}`;

  const lineCount = src.trim().length === 0 ? 0 : src.split(/\r?\n/).length;
  const asyncMatches = combined.match(/\b(async|await|Promise|setTimeout|setInterval|queueMicrotask)\b/g) || [];
  const branchMatches = src.match(/\b(if|else|switch|case|for|while|do|try|catch|finally)\b|[?:]|&&|\|\|/g) || [];
  const signals = [];
  for (const rule of LOCAL_SIGNAL_RULES) {
    if (rule.pattern.test(combined)) {
      signals.push(rule.id);
    }
  }
  if (branchMatches.length >= 6) {
    signals.push("high-branching-density");
  }
  if (lineCount >= 25) {
    signals.push("multi-function-surface");
  }

  const rawScore =
    lineCount === 0 && trace.trim().length === 0
      ? 0
      : Math.round(lineCount * 0.8 + asyncMatches.length * 6 + branchMatches.length * 2.5 + signals.length * 7);
  const score = Math.max(0, Math.min(100, rawScore));

  const totalChars = src.length + testSrc.length + trace.length;
  const estimatedPromptTokens = totalChars === 0 ? 0 : 320 + Math.ceil(totalChars / 3.8);

  const escalatedToFrontier =
    normalizedMode === "nexus-auto" && score >= NEXUS_AUTO_ESCALATION_THRESHOLD;
  const openWeightTokenSharePct =
    normalizedMode === "open-weight" ? 100 : escalatedToFrontier ? 74 : 100;

  let autoResolutionLabel = "Pinned 100% open-weight (zero closed-model calls)";
  if (normalizedMode === "nexus-auto") {
    autoResolutionLabel = escalatedToFrontier
      ? 'Escalates Lane B via model "auto" (score >= 70 concurrency/rollback risk)'
      : 'Kept 100% open-weight by model "auto" (score < 70 threshold, $0 frontier spend)';
  }

  const hasSecuritySignal =
    signals.includes("sql-query-construction") ||
    /\b(eval|innerHTML|dangerouslySetInnerHTML|execSync|SELECT\s+|WHERE\s+|sanitize|escape)\b/i.test(src);

  let securityAdvisory = null;
  if (cleanLora) {
    securityAdvisory = hasSecuritySignal
      ? `CWE / security signal detected. Serverless LoRA (${cleanLora}) active on Lane A at base per-token pricing ($0 idle GPU), pluggable with Forge-cyber-1 Cyber Access adapters.`
      : `Serverless LoRA (${cleanLora}) active on Lane A at base per-token pricing ($0 idle GPU).`;
  } else if (hasSecuritySignal) {
    securityAdvisory =
      "CWE / SQL safety signal detected. Lane A uses DeepSeek-V4.1-Flash open base; plug in a Serverless LoRA or Forge-cyber-1 adapter (requires Fireworks Cyber Access Program sandbox approval).";
  }

  const isSpot = normalizedTier === "spot";
  const surgicalModel =
    cleanLora || (isSpot ? "deepseek-v4p1-flash-1017-us-spot" : "deepseek-v4p1-flash-1017-ultrafast");
  const hardenedBaseModel = isSpot ? "kimi-k3p1-pro-us-spot" : "kimi-k3p1-pro-ultrafast";
  const adversarialModel = isSpot ? "glm-5p3-us-spot" : "glm-fast-latest";
  const cegisModel = isSpot ? "deepseek-v4p1-flash-1017-us-spot" : "deepseek-v4p1-flash-1017-ultrafast";

  const promptTokens = estimatedPromptTokens || 320;
  const openWeightCost = Number(
    (
      estimateLocalCostUsd(surgicalModel, promptTokens, 420) +
      estimateLocalCostUsd(hardenedBaseModel, promptTokens, 480) +
      estimateLocalCostUsd(adversarialModel, promptTokens, 450) +
      estimateLocalCostUsd(cegisModel, promptTokens, 500)
    ).toFixed(6)
  );
  const escalatedCost = Number(
    (
      estimateLocalCostUsd(surgicalModel, promptTokens, 420) +
      estimateLocalCostUsd("auto", promptTokens, 480) +
      estimateLocalCostUsd(adversarialModel, promptTokens, 450) +
      estimateLocalCostUsd(cegisModel, promptTokens, 500)
    ).toFixed(6)
  );
  const estimatedTrackCostUsd = escalatedToFrontier ? escalatedCost : openWeightCost;
  const estimatedFrontierCostUsd = estimateLocalCostUsd("frontier-45tps", promptTokens * 4, 1850);
  const estimatedSavingsPct =
    estimatedFrontierCostUsd > 0
      ? Number((((estimatedFrontierCostUsd - estimatedTrackCostUsd) / estimatedFrontierCostUsd) * 100).toFixed(1))
      : 0;

  return {
    routingMode: normalizedMode,
    servingTier: normalizedTier,
    loraModel: cleanLora,
    complexity: {
      score,
      lineCount,
      asyncCount: asyncMatches.length,
      branchCount: branchMatches.length,
      signals,
      estimatedPromptTokens
    },
    nexusDecision: {
      threshold: NEXUS_AUTO_ESCALATION_THRESHOLD,
      escalatedToFrontier,
      openWeightTokenSharePct,
      autoResolutionLabel,
      servingTier: normalizedTier,
      loraAdapter: cleanLora || null,
      securitySignalDetected: hasSecuritySignal,
      securityAdvisory,
      estimatedTrackCostUsd,
      estimatedOpenWeightCostUsd: openWeightCost,
      estimatedFrontierCostUsd,
      estimatedSavingsPct
    },
    lanes: createDefaultLanes(normalizedMode, normalizedTier, cleanLora)
  };
}

export function createInitialVelocity() {
  return {
    fastTokens: 0,
    fastTokPerSec: 0,
    fastElapsedMs: 0,
    fastPct: 0,
    legacyTokens: 0,
    legacyTokPerSec: 45,
    legacyElapsedMs: 0,
    legacyPct: 0,
    done: false
  };
}

export function createStore() {
  const initialRoutingMode = "open-weight";
  const initialServingTier = "ultrafast";
  let state = {
    health: {
      ok: true,
      serverEnvKeyConfigured: false,
      executionMode: "replay"
    },
    scenarios: [],
    selectedScenarioId: "",
    scenarioBaseline: null,
    routingMode: initialRoutingMode,
    servingTier: initialServingTier,
    loraModel: "",
    executionMode: "auto",
    credentials: {
      apiKey: "",
      anthropicApiKey: "",
      openaiApiKey: ""
    },
    editorCode: "",
    editorTests: "",
    stackTrace: "",
    leftTab: "code",
    rightTab: "diff",
    v1Protocol: "openai",
    nexusHarness: "claude",
    nexusConfig: null,
    baselineResult: null,
    mutationNotice: null,
    racing: false,
    racePhase: "idle",
    raceError: "",
    routeInfo: estimateLocalRoutePreview("", "", "", initialRoutingMode, initialServingTier, ""),
    lanes: createDefaultLanes(initialRoutingMode, initialServingTier, ""),
    cegisRepair: null,
    winner: null,
    attestation: null,
    postmortemMarkdown: "",
    lastRaceExecutionMode: null,
    summaryMetrics: null,
    velocity: {
      fastTokens: 0,
      fastTokPerSec: 0,
      fastElapsedMs: 0,
      fastPct: 0,
      legacyTokens: 0,
      legacyTokPerSec: 45,
      legacyElapsedMs: 0,
      legacyPct: 0,
      done: false
    },
    selectedLaneKey: null,
    trackComparison: { "open-weight": null, "nexus-auto": null },
    comparingTracks: false,
    v1Result: null,
    v1Loading: false,
    suiteRunning: false,
    suiteStatus: "",
    suiteResults: [],
    suiteAggregate: null,
    roiRepairsPerDay: 250,
    keyVerifyResult: null,
    keyVerifying: false,
    tour: {
      active: false,
      stepIndex: 0
    }
  };

  const listeners = new Set();

  function getState() {
    return state;
  }

  function setState(updater) {
    const patch = typeof updater === "function" ? updater(state) : updater;
    state = { ...state, ...patch };
    for (const listener of listeners) {
      listener(state);
    }
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return { getState, setState, subscribe };
}

export function getEffectiveExecutionMode(state) {
  if (state.executionMode === "replay") return "replay";
  const hasKey = Boolean(state.credentials?.apiKey || state.health?.serverEnvKeyConfigured);
  if (!hasKey) return "replay";
  if (state.lastRaceExecutionMode === "replay-fallback") return "replay-fallback";
  return "live";
}

function normalizeLineEndings(value) {
  return String(value ?? "").replace(/\r\n/g, "\n");
}

export function isScenarioModified(state) {
  const id = state?.selectedScenarioId;
  if (!id || id === "custom") return false;
  const ref =
    state?.scenarioBaseline?.id === id
      ? state.scenarioBaseline
      : (state?.scenarios || []).find((s) => s.id === id);
  if (!ref || (ref.buggyCode == null && ref.baselineTests == null)) {
    return false;
  }
  const codeModified =
    ref.buggyCode != null &&
    normalizeLineEndings(state.editorCode) !== normalizeLineEndings(ref.buggyCode);
  const testsModified =
    ref.baselineTests != null &&
    normalizeLineEndings(state.editorTests) !== normalizeLineEndings(ref.baselineTests);
  return codeModified || testsModified;
}

export function getSelectedPatchData(state) {
  const key = state.selectedLaneKey;
  if (key === "cegis_repair" && state.cegisRepair) {
    const r = state.cegisRepair;
    return {
      key: "cegis_repair",
      title: "CEGIS Round-2 counterexample repair",
      modelId: r.modelId || "deepseek-v4p1-flash-1017-ultrafast",
      code: r.repairedCode || "",
      unifiedDiff: r.unifiedDiff || (r.diff && r.diff.unifiedDiff) || "",
      diff: r.diff || null,
      passedAll: Boolean(r.passedAll)
    };
  }

  if (key && state.lanes?.[key] && (state.lanes[key].patchedCode || state.lanes[key].diff)) {
    const lane = state.lanes[key];
    return {
      key,
      title: lane.label || key,
      modelId: lane.modelId,
      code: lane.patchedCode || "",
      unifiedDiff: (lane.diff && lane.diff.unifiedDiff) || lane.unifiedDiff || "",
      diff: lane.diff || null,
      passedAll: Boolean(lane.passedAll)
    };
  }

  if (state.winner) {
    const w = state.winner;
    return {
      key: w.strategy || "winner",
      title: w.label || "Winning verified patch",
      modelId: w.modelId || "",
      code: w.patchedCode || w.repairedCode || "",
      unifiedDiff: w.unifiedDiff || (w.diff && w.diff.unifiedDiff) || "",
      diff: w.diff || null,
      passedAll: Boolean(w.passedAll)
    };
  }

  if (state.cegisRepair) {
    const r = state.cegisRepair;
    return {
      key: "cegis_repair",
      title: "CEGIS Round-2 counterexample repair",
      modelId: r.modelId || "deepseek-v4p1-flash-1017-ultrafast",
      code: r.repairedCode || "",
      unifiedDiff: r.unifiedDiff || (r.diff && r.diff.unifiedDiff) || "",
      diff: r.diff || null,
      passedAll: Boolean(r.passedAll)
    };
  }

  if (!state.winner && !state.selectedLaneKey && state.mutationNotice?.diff?.unifiedDiff) {
    return {
      key: "mutation",
      title: `Injected live fault (line ${state.mutationNotice.lineNumber || "?"})`,
      modelId: state.mutationNotice.description || "mutator",
      code: "",
      unifiedDiff: state.mutationNotice.diff.unifiedDiff,
      diff: state.mutationNotice.diff,
      passedAll: false
    };
  }

  return null;
}

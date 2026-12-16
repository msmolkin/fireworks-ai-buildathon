import { MODELS, STRATEGIES, estimateCostUsd } from "./catalog.mjs";

export const NEXUS_AUTO_ESCALATION_THRESHOLD = 70;

const SIGNAL_RULES = [
  {
    id: "async-concurrency",
    pattern: /\b(async|await|Promise|setTimeout|setInterval|queueMicrotask)\b/
  },
  {
    id: "shared-state-synchronization",
    pattern: /\b(Map|Set|WeakMap|lock|inflight|mutex|semaphore|queue)\b/i
  },
  {
    id: "sql-query-construction",
    pattern: /\b(SELECT|INSERT|UPDATE|DELETE|WHERE|SQL|NULL|IN\s*\()\b/i
  },
  {
    id: "streaming-boundary-parsing",
    pattern: /\b(stream|chunk|buffer|split|SSE|Readable|Transform|decoder)\b/i
  },
  {
    id: "temporal-clock-sensitivity",
    pattern: /\b(Date\.now|performance\.now|timeout|TTL|rate|bucket|clock|drift)\b/i
  },
  {
    id: "error-rollback-paths",
    pattern: /\b(try|catch|finally|throw|reject|Error)\b/
  }
];

function countMatches(text, regex) {
  if (!text) return 0;
  const matches = text.match(regex);
  return matches ? matches.length : 0;
}

/**
 * Compute deterministic AST/lexical complexity metrics for an incident.
 */
export function analyzeIncidentComplexity({
  buggyCode = "",
  baselineTests = "",
  stackTrace = ""
} = {}) {
  const code = String(buggyCode || "");
  const tests = String(baselineTests || "");
  const trace = String(stackTrace || "");
  const combined = `${code}\n${trace}`;

  const lineCount = code.trim().length === 0 ? 0 : code.split(/\r?\n/).length;
  const asyncCount = countMatches(
    combined,
    /\b(async|await|Promise|setTimeout|setInterval|queueMicrotask)\b/g
  );
  const branchCount = countMatches(
    code,
    /\b(if|else|switch|case|for|while|do|try|catch|finally)\b|[?:]|&&|\|\|/g
  );

  const signals = [];
  for (const rule of SIGNAL_RULES) {
    if (rule.pattern.test(combined)) {
      signals.push(rule.id);
    }
  }
  if (branchCount >= 6) {
    signals.push("high-branching-density");
  }
  if (lineCount >= 25) {
    signals.push("multi-function-surface");
  }

  const rawScore =
    lineCount === 0 && trace.trim().length === 0
      ? 0
      : Math.round(lineCount * 0.8 + asyncCount * 6 + branchCount * 2.5 + signals.length * 7);
  const score = Math.max(0, Math.min(100, rawScore));

  const totalChars = code.length + tests.length + trace.length;
  const estimatedPromptTokens =
    totalChars === 0 ? 0 : 320 + Math.ceil(totalChars / 3.8);

  return {
    score,
    signals,
    lineCount,
    asyncCount,
    branchCount,
    estimatedPromptTokens
  };
}

function buildLaneAssignment(strategy, modelId) {
  const strat = STRATEGIES[strategy];
  const spec = MODELS[modelId] || MODELS[strat.defaultModel];
  return {
    strategy,
    label: strat.label,
    shortLabel: strat.shortLabel,
    role: strat.role,
    modelId: spec.id,
    apiModel: spec.apiModel,
    modelLabel: spec.label,
    openWeight: spec.openWeight,
    targetTokPerSec: spec.targetTokPerSec,
    ttftMs: spec.ttftMs
  };
}

/**
 * Route an incident across 3 Round-1 speculative lanes and Round-2 CEGIS repair.
 */
export function routeIncident({
  buggyCode = "",
  baselineTests = "",
  stackTrace = "",
  routingMode = "open-weight"
} = {}) {
  const normalizedMode = routingMode === "nexus-auto" ? "nexus-auto" : "open-weight";
  const complexity = analyzeIncidentComplexity({ buggyCode, baselineTests, stackTrace });

  const hardenedModel =
    normalizedMode === "nexus-auto" ? "auto" : "kimi-k3p1-pro-ultrafast";

  const lanes = {
    surgical: buildLaneAssignment("surgical", "deepseek-v4p1-flash-1017-ultrafast"),
    hardened: buildLaneAssignment("hardened", hardenedModel),
    adversarial: buildLaneAssignment("adversarial", "glm-fast-latest"),
    cegis_repair: buildLaneAssignment("cegis_repair", "deepseek-v4p1-flash-1017-ultrafast")
  };

  const signalSummary =
    complexity.signals.length > 0 ? complexity.signals.join(", ") : "standard-control-flow";

  const rationale =
    normalizedMode === "nexus-auto"
      ? `Complexity ${complexity.score}/100 (${signalSummary}). Nexus Auto routes deep hardening via model "auto" while pinning surgical, adversarial breaker, and Round-2 CEGIS repair to Ultra-fast open-weight routers.`
      : `Complexity ${complexity.score}/100 (${signalSummary}). Open-weight only track fans out across DeepSeek V4.1 Flash Ultra-fast, Kimi K3.1 Pro Ultra-fast, and GLM Fast Latest with DeepSeek V4.1 Flash reserved for Round-2 CEGIS micro-repair.`;

  const escalatedToFrontier =
    normalizedMode === "nexus-auto" && complexity.score >= NEXUS_AUTO_ESCALATION_THRESHOLD;
  const openWeightTokenSharePct =
    normalizedMode === "open-weight" ? 100 : escalatedToFrontier ? 74 : 100;

  const autoResolutionLabel =
    normalizedMode === "open-weight"
      ? "Pinned 100% open-weight (zero closed-model calls)"
      : escalatedToFrontier
        ? 'Escalates Lane B via model "auto" (score >= 70 concurrency/rollback risk)'
        : 'Kept 100% open-weight by model "auto" (score < 70 threshold, $0 frontier spend)';

  const promptTokens = complexity.estimatedPromptTokens;
  // 1850 total completion tokens split across 4 calls with Lane B at 26% (481) -> 74% open-weight
  const laneCompletionTokens = {
    surgical: 470,
    hardened: 481,
    adversarial: 499,
    cegis_repair: 400
  };
  const totalCompletionTokens = 1850;

  const estimateTrackCost = (laneBModelId) =>
    Number(
      (
        estimateCostUsd(
          "deepseek-v4p1-flash-1017-ultrafast",
          promptTokens,
          laneCompletionTokens.surgical
        ) +
        estimateCostUsd(laneBModelId, promptTokens, laneCompletionTokens.hardened) +
        estimateCostUsd("glm-fast-latest", promptTokens, laneCompletionTokens.adversarial) +
        estimateCostUsd(
          "deepseek-v4p1-flash-1017-ultrafast",
          promptTokens,
          laneCompletionTokens.cegis_repair
        )
      ).toFixed(6)
    );

  const estimatedOpenWeightCostUsd = estimateTrackCost("kimi-k3p1-pro-ultrafast");
  const estimatedTrackCostUsd = escalatedToFrontier
    ? estimateTrackCost("auto")
    : estimatedOpenWeightCostUsd;
  const estimatedFrontierCostUsd = estimateCostUsd(
    "frontier-45tps",
    promptTokens,
    totalCompletionTokens
  );
  const estimatedSavingsPct =
    estimatedFrontierCostUsd > 0
      ? Number(
          (
            ((estimatedFrontierCostUsd - estimatedTrackCostUsd) / estimatedFrontierCostUsd) *
            100
          ).toFixed(1)
        )
      : 0;

  const nexusDecision = {
    threshold: NEXUS_AUTO_ESCALATION_THRESHOLD,
    escalatedToFrontier,
    openWeightTokenSharePct,
    autoResolutionLabel,
    estimatedTrackCostUsd,
    estimatedOpenWeightCostUsd,
    estimatedFrontierCostUsd,
    estimatedSavingsPct
  };

  return {
    routingMode: normalizedMode,
    complexity,
    lanes,
    rationale,
    nexusDecision
  };
}

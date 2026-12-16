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
    body: "Invoke POST /v1/chat/completions to inspect x-flashpoint-* verification headers and export Fireworks Nexus CLI configs.",
    actionLabel: "Test /v1 gateway"
  }
];

export function createDefaultLanes(routingMode = "open-weight") {
  const hardenedModel =
    routingMode === "nexus-auto"
      ? "auto"
      : "kimi-k3p1-pro-ultrafast";

  return {
    surgical: {
      strategy: "surgical",
      label: "Surgical minimal fix",
      modelId: "deepseek-v4p1-flash-1017-ultrafast",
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
      modelId: "glm-fast-latest",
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

export function estimateLocalRoutePreview(code = "", tests = "", stackTrace = "", routingMode = "open-weight") {
  const combined = `${code}\n${tests}\n${stackTrace}`;
  const lineCount = code ? code.split("\n").length : 0;
  const asyncMatches = combined.match(/\b(async|await|Promise|setTimeout|setInterval|Map|Set|finally|catch)\b/g) || [];
  const branchMatches = combined.match(/\b(if|else|switch|case|for|while|try)\b/g) || [];
  const signals = [];
  if (/\b(async|await|Promise)\b/.test(combined)) signals.push("Async concurrency primitives");
  if (/\b(Map|Set|lock|inflight|idempoten)/i.test(combined)) signals.push("Shared mutable state / lock lifecycle");
  if (/\b(sql|select|where|query|param)/i.test(combined)) signals.push("Query parameterization / escaping");
  if (/\b(stream|chunk|buffer|sse|delimiter)/i.test(combined)) signals.push("Streaming frame boundary parsing");
  if (/\b(rate|bucket|refill|clock|Date\.now|nowMs)/i.test(combined)) signals.push("Clock & token bucket arithmetic");
  if (signals.length === 0) signals.push("Standard synchronous module");

  const rawScore = Math.min(
    98,
    Math.max(18, Math.round(lineCount * 0.7 + asyncMatches.length * 4 + branchMatches.length * 2.5))
  );

  return {
    routingMode,
    complexity: {
      score: rawScore,
      lineCount,
      asyncCount: asyncMatches.length,
      branchCount: branchMatches.length,
      signals
    },
    lanes: createDefaultLanes(routingMode)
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
  let state = {
    health: {
      ok: true,
      serverEnvKeyConfigured: false,
      executionMode: "replay"
    },
    scenarios: [],
    selectedScenarioId: "",
    routingMode: initialRoutingMode,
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
    nexusHarness: "claude",
    nexusConfig: null,
    baselineResult: null,
    mutationNotice: null,
    racing: false,
    racePhase: "idle",
    raceError: "",
    routeInfo: estimateLocalRoutePreview("", "", "", initialRoutingMode),
    lanes: createDefaultLanes(initialRoutingMode),
    cegisRepair: null,
    winner: null,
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
    v1Result: null,
    v1Loading: false,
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
  if (state.executionMode === "live") {
    return state.credentials.apiKey || state.health.serverEnvKeyConfigured ? "live" : "replay";
  }
  return state.credentials.apiKey || state.health.serverEnvKeyConfigured ? "live" : "replay";
}

export function getSelectedPatchData(state) {
  if (state.mutationNotice?.diff?.unifiedDiff) {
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

  if (key && state.lanes[key] && (state.lanes[key].patchedCode || state.lanes[key].diff)) {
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

  return null;
}

import { createVerificationAttestation } from "./attestation.mjs";
import { compareAgainstFrontier } from "./catalog.mjs";
import { streamCegisRepair, streamPatchCandidate } from "./client.mjs";
import { generateNexusConfigs } from "./exporter.mjs";
import { generateIncidentPostmortem } from "./postmortem.mjs";
import { routeIncident } from "./router.mjs";

function formatCounterexampleDiagnostic(adversarialResult) {
  if (!adversarialResult) {
    return "Adversarial counterexample suite failed.";
  }
  const failingCases = Array.isArray(adversarialResult.cases)
    ? adversarialResult.cases.filter((c) => !c.ok)
    : [];

  if (failingCases.length > 0) {
    return failingCases
      .map((c) => `- ${c.name}: ${c.diagnostic || "assertion failed"}`)
      .join("\n");
  }

  return String(adversarialResult.rawOutput || "Adversarial counterexample test failed.")
    .trim()
    .slice(0, 1200);
}

function summarizeCounterexampleName(adversarialResult) {
  const failingCases = Array.isArray(adversarialResult?.cases)
    ? adversarialResult.cases.filter((c) => !c.ok)
    : [];
  if (failingCases.length > 0) {
    return failingCases[0].name;
  }
  return "Adversarial counterexample caught";
}

function compareCandidates(a, b) {
  if (Boolean(a.passedAll) !== Boolean(b.passedAll)) {
    return a.passedAll ? -1 : 1;
  }
  if (Boolean(a.passedBaseline) !== Boolean(b.passedBaseline)) {
    return a.passedBaseline ? -1 : 1;
  }
  if ((b.totalTestsPassed ?? 0) !== (a.totalTestsPassed ?? 0)) {
    return (b.totalTestsPassed ?? 0) - (a.totalTestsPassed ?? 0);
  }
  const aChanged = a.diff?.changedLines ?? Number.MAX_SAFE_INTEGER;
  const bChanged = b.diff?.changedLines ?? Number.MAX_SAFE_INTEGER;
  if (aChanged !== bChanged) {
    return aChanged - bChanged;
  }
  const aLatency = (a.generationMs ?? a.repairMs ?? 0) + (a.sandboxMs ?? 0);
  const bLatency = (b.generationMs ?? b.repairMs ?? 0) + (b.sandboxMs ?? 0);
  return aLatency - bLatency;
}

/**
 * Execute the 2-Round CEGIS speculative patch race with live/replay streaming
 * and real Node TAP sandbox verification.
 */
export async function runSpeculativeRace({
  scenario = null,
  scenarioId = "custom",
  synthesizedCandidates: preSynthesizedCandidates = null,
  buggyCode,
  baselineTests,
  stackTrace,
  routingMode = "open-weight",
  servingTier = "ultrafast",
  loraModel = "",
  executionMode = "auto",
  credentials = {},
  verifier,
  onEvent = () => {},
  gatewayOrigin = "http://localhost:4310"
} = {}) {
  if (!verifier || typeof verifier.runBaseline !== "function" || typeof verifier.verifyCandidate !== "function") {
    throw new Error("runSpeculativeRace requires a verifier with runBaseline() and verifyCandidate()");
  }

  const raceStartedAt = performance.now();
  const effectiveScenarioId = scenario?.id || scenarioId || "custom";
  const effectiveBuggyCode = buggyCode ?? scenario?.buggyCode ?? "";
  const effectiveBaselineTests = baselineTests ?? scenario?.baselineTests ?? "";
  const effectiveStackTrace = stackTrace ?? scenario?.stackTrace ?? "";
  const effectiveServingTier = servingTier === "spot" ? "spot" : "ultrafast";
  const effectiveLoraModel = String(
    loraModel || credentials?.loraModel || process.env.FIREWORKS_LORA_ADAPTER || ""
  ).trim();

  const cleanApiKey = String(credentials?.apiKey || "").trim();
  const resolvedExecutionMode =
    executionMode === "replay" ? "replay" : cleanApiKey ? "live" : "replay";

  // 1. Route incident across Fireworks Nexus / Ultra-fast / Spot / LoRA lanes
  const route = routeIncident({
    buggyCode: effectiveBuggyCode,
    baselineTests: effectiveBaselineTests,
    stackTrace: effectiveStackTrace,
    routingMode,
    servingTier: effectiveServingTier,
    loraModel: effectiveLoraModel
  });

  const routeLanesList = ["surgical", "hardened", "adversarial"].map((strategy) => {
    const lane = route.lanes[strategy];
    return {
      strategy: lane.strategy,
      label: lane.label,
      shortLabel: lane.shortLabel,
      modelId: lane.modelId,
      apiModel: lane.apiModel,
      modelLabel: lane.modelLabel,
      openWeight: lane.openWeight,
      isLora: Boolean(lane.isLora),
      targetTokPerSec: lane.targetTokPerSec
    };
  });

  onEvent("route", {
    routingMode: route.routingMode,
    servingTier: route.servingTier,
    loraAdapter: route.loraAdapter,
    executionMode: resolvedExecutionMode,
    complexity: route.complexity,
    nexusDecision: route.nexusDecision,
    rationale: route.rationale,
    lanes: routeLanesList
  });

  // 2. Reproduce baseline failure in isolated TAP sandbox
  const baseline = await verifier.runBaseline({
    buggyCode: effectiveBuggyCode,
    baselineTests: effectiveBaselineTests
  });

  onEvent("baseline", {
    passed: baseline.passed,
    passedCount: baseline.passedCount,
    failedCount: baseline.failedCount,
    totalCount: baseline.totalCount,
    durationMs: baseline.durationMs,
    cases: baseline.cases,
    rawOutput: baseline.rawOutput
  });

  // 3. Round 1 parallel speculative fan-out across Surgical, Hardened, Adversarial Breaker
  const strategies = ["surgical", "hardened", "adversarial"];
  const fallbackReplayCode = baseline.passed ? effectiveBuggyCode : effectiveBuggyCode;

  let synthesizedCandidates =
    preSynthesizedCandidates && typeof preSynthesizedCandidates === "object"
      ? preSynthesizedCandidates?.candidates || preSynthesizedCandidates
      : null;
  if (!scenario && !synthesizedCandidates && resolvedExecutionMode === "replay") {
    try {
      const synthMod = await import("../sandbox/synthesizer.mjs");
      if (typeof synthMod?.synthesizeOfflineCandidates === "function") {
        const synthResult = await synthMod.synthesizeOfflineCandidates({
          buggyCode: effectiveBuggyCode,
          baselineTests: effectiveBaselineTests,
          verifier
        });
        synthesizedCandidates = synthResult?.candidates || synthResult || null;
      }
    } catch {
      synthesizedCandidates = null;
    }
  }

  const generationPromises = strategies.map((strategy) => {
    const laneSpec = route.lanes[strategy];
    const scenarioCandidate = scenario?.candidates?.[strategy];
    const synthCandidate = synthesizedCandidates?.[strategy];
    const replayCandidate = scenarioCandidate
      ? {
          rationale: scenarioCandidate.rationale,
          patchedCode: scenarioCandidate.patchedCode,
          adversarialTests: scenarioCandidate.adversarialTests || scenario?.adversarialTests || ""
        }
      : synthCandidate && typeof synthCandidate === "object"
        ? synthCandidate
        : {
            rationale: baseline.passed
              ? "Baseline suite already passes; preserving current implementation."
              : `${laneSpec.label} speculative candidate.`,
            patchedCode: fallbackReplayCode,
            adversarialTests: scenario?.adversarialTests || ""
          };

    return streamPatchCandidate({
      strategy,
      modelId: laneSpec.modelId,
      buggyCode: effectiveBuggyCode,
      baselineTests: effectiveBaselineTests,
      stackTrace: effectiveStackTrace,
      replayCandidate,
      apiKey: cleanApiKey,
      anthropicApiKey: credentials?.anthropicApiKey || "",
      openaiApiKey: credentials?.openaiApiKey || "",
      baseUrl: credentials?.baseUrl,
      executionMode: resolvedExecutionMode,
      onToken: (tokenFrame) => {
        onEvent("token", {
          round: 1,
          strategy,
          modelId: laneSpec.modelId,
          ...tokenFrame
        });
      }
    }).then((result) => [strategy, result]);
  });

  const generatedEntries = await Promise.all(generationPromises);
  const generatedByStrategy = Object.fromEntries(generatedEntries);

  // Share Breaker's adversarialTests across all Round-1 candidates for cross-verification
  const sharedAdversarialTests =
    generatedByStrategy.adversarial?.adversarialTests ||
    scenario?.candidates?.adversarial?.adversarialTests ||
    scenario?.adversarialTests ||
    synthesizedCandidates?.adversarial?.adversarialTests ||
    "";

  // 4. Parallel isolated TAP sandbox verification for Round-1 lanes
  const verifiedEntries = await Promise.all(
    strategies.map(async (strategy) => {
      const gen = generatedByStrategy[strategy];
      const laneSpec = route.lanes[strategy];
      const verification = await verifier.verifyCandidate({
        buggyCode: effectiveBuggyCode,
        patchedCode: gen.patchedCode,
        baselineTests: effectiveBaselineTests,
        adversarialTests: sharedAdversarialTests
      });

      const laneVerified = {
        round: 1,
        strategy,
        modelId: gen.modelId,
        apiModel: gen.apiModel,
        label: laneSpec.label,
        shortLabel: laneSpec.shortLabel,
        rationale: gen.rationale,
        patchedCode: gen.patchedCode,
        adversarialTests: sharedAdversarialTests,
        passedBaseline: verification.passedBaseline,
        passedAdversarial: verification.passedAdversarial,
        passedAll: verification.passedAll,
        totalTestsPassed: verification.totalTestsPassed,
        totalTestsRun: verification.totalTestsRun,
        baselineResult: verification.baselineResult,
        adversarialResult: verification.adversarialResult,
        diff: verification.diff,
        generationMs: gen.generationMs,
        sandboxMs: verification.sandboxMs,
        tokPerSec: gen.tokPerSec,
        ttftMs: gen.ttftMs,
        tokensGenerated: gen.tokensGenerated,
        promptTokens: gen.promptTokens,
        costUsd: gen.costUsd,
        executionMode: gen.executionMode,
        preemptionFallback: Boolean(gen.preemptionFallback),
        preemptedFromModel: gen.preemptedFromModel || null,
        autoRouterFallback: Boolean(gen.autoRouterFallback),
        autoFallbackFromModel: gen.autoFallbackFromModel || null,
        liveFallback: Boolean(gen.liveFallback),
        fallbackReason: gen.fallbackReason
      };

      onEvent("lane_verified", laneVerified);
      return [strategy, laneVerified];
    })
  );

  const lanesByStrategy = Object.fromEntries(verifiedEntries);
  const surgicalLane = lanesByStrategy.surgical;

  // 5. Round 2 Conditional CEGIS Micro-Repair
  let cegisRepair = null;
  let cegisRoundsUsed = 1;
  let counterexamplesCaught = 0;

  const surgicalCaughtByAdversarial =
    Boolean(surgicalLane?.passedBaseline) && !surgicalLane?.passedAdversarial;
  const replayRepairedCode =
    scenario?.candidates?.surgical?.repairedCode ||
    synthesizedCandidates?.surgical?.repairedCode ||
    "";
  const canRunCegisRepair =
    surgicalCaughtByAdversarial &&
    (Boolean(replayRepairedCode) || resolvedExecutionMode === "live");

  if (canRunCegisRepair) {
    cegisRoundsUsed = 2;
    const failingAdvCount = Array.isArray(surgicalLane.adversarialResult?.cases)
      ? surgicalLane.adversarialResult.cases.filter((c) => !c.ok).length
      : 0;
    counterexamplesCaught = Math.max(1, failingAdvCount);

    const counterexampleDiagnostic = formatCounterexampleDiagnostic(
      surgicalLane.adversarialResult
    );
    const repairLaneSpec = route.lanes.cegis_repair;

    const repairGen = await streamCegisRepair({
      buggyCode: effectiveBuggyCode,
      baselineTests: effectiveBaselineTests,
      failingCode: surgicalLane.patchedCode,
      counterexampleDiagnostic,
      modelId: repairLaneSpec.modelId,
      replayRepair: {
        patchedCode: replayRepairedCode,
        rationale:
          scenario?.candidates?.surgical?.repairRationale ||
          synthesizedCandidates?.surgical?.repairRationale ||
          "Round-2 CEGIS micro-repair resolving the failing adversarial counterexample."
      },
      apiKey: cleanApiKey,
      anthropicApiKey: credentials?.anthropicApiKey || "",
      openaiApiKey: credentials?.openaiApiKey || "",
      baseUrl: credentials?.baseUrl,
      executionMode: resolvedExecutionMode,
      onToken: (tokenFrame) => {
        onEvent("token", {
          round: 2,
          strategy: "cegis_repair",
          modelId: repairLaneSpec.modelId,
          ...tokenFrame
        });
      }
    });

    const repairVerify = await verifier.verifyCandidate({
      buggyCode: effectiveBuggyCode,
      patchedCode: repairGen.patchedCode,
      baselineTests: effectiveBaselineTests,
      adversarialTests: sharedAdversarialTests
    });

    cegisRepair = {
      lane: "surgical",
      strategy: "cegis_repair",
      round: 2,
      modelId: repairGen.modelId,
      apiModel: repairGen.apiModel,
      label: repairLaneSpec.label,
      shortLabel: repairLaneSpec.shortLabel,
      rationale: repairGen.rationale,
      counterexampleCaught: summarizeCounterexampleName(surgicalLane.adversarialResult),
      counterexampleDiagnostic,
      beforeScore: `${surgicalLane.totalTestsPassed}/${surgicalLane.totalTestsRun}`,
      afterScore: `${repairVerify.totalTestsPassed}/${repairVerify.totalTestsRun}`,
      repairedCode: repairGen.patchedCode,
      patchedCode: repairGen.patchedCode,
      adversarialTests: sharedAdversarialTests,
      unifiedDiff: repairVerify.diff?.unifiedDiff || "",
      diff: repairVerify.diff,
      passedBaseline: repairVerify.passedBaseline,
      passedAdversarial: repairVerify.passedAdversarial,
      passedAll: repairVerify.passedAll,
      totalTestsPassed: repairVerify.totalTestsPassed,
      totalTestsRun: repairVerify.totalTestsRun,
      baselineResult: repairVerify.baselineResult,
      adversarialResult: repairVerify.adversarialResult,
      repairMs: repairGen.repairMs,
      sandboxMs: repairVerify.sandboxMs,
      tokPerSec: repairGen.tokPerSec,
      ttftMs: repairGen.ttftMs,
      tokensGenerated: repairGen.tokensGenerated,
      promptTokens: repairGen.promptTokens,
      costUsd: repairGen.costUsd,
      executionMode: repairGen.executionMode,
      preemptionFallback: Boolean(repairGen.preemptionFallback),
      preemptedFromModel: repairGen.preemptedFromModel || null,
      autoRouterFallback: Boolean(repairGen.autoRouterFallback),
      autoFallbackFromModel: repairGen.autoFallbackFromModel || null,
      liveFallback: Boolean(repairGen.liveFallback),
      fallbackReason: repairGen.fallbackReason
    };

    onEvent("cegis_repair", cegisRepair);
  }

  // 6. Pareto Winner Selection (passedAll -> totalTestsPassed -> smallest diff -> fastest)
  const lanesList = strategies.map((s) => lanesByStrategy[s]);
  const candidatePool = cegisRepair ? [...lanesList, cegisRepair] : [...lanesList];
  candidatePool.sort(compareCandidates);
  const winner = candidatePool[0];

  // 7. Summary Telemetry & Fireworks Nexus Config
  const wallMs = Math.max(1, Math.round(performance.now() - raceStartedAt));
  const round1MaxTokens = Math.max(...lanesList.map((l) => l.tokensGenerated || 0), 1);
  const causalCompletionTokens = round1MaxTokens + (cegisRepair ? cegisRepair.tokensGenerated : 0);
  const totalTokens =
    lanesList.reduce((acc, l) => acc + (l.tokensGenerated || 0), 0) +
    (cegisRepair ? cegisRepair.tokensGenerated : 0);
  const totalPromptTokens =
    lanesList.reduce((acc, l) => acc + (l.promptTokens || 0), 0) +
    (cegisRepair ? cegisRepair.promptTokens : 0);
  const totalCostUsd =
    lanesList.reduce((acc, l) => acc + (l.costUsd || 0), 0) +
    (cegisRepair ? cegisRepair.costUsd : 0);
  const peakTokPerSec = Math.max(
    ...lanesList.map((l) => l.tokPerSec || 0),
    cegisRepair ? cegisRepair.tokPerSec || 0 : 0
  );

  const comparison = compareAgainstFrontier({
    promptTokens: totalPromptTokens,
    completionTokens: totalTokens,
    causalCompletionTokens,
    wallMs,
    causalRounds: cegisRoundsUsed,
    totalCostUsd
  });

  const summaryMetrics = {
    wallMs,
    legacyWallMs: comparison.legacyWallMs,
    speedupFactor: comparison.speedupFactor,
    totalTokens,
    causalCompletionTokens,
    totalCostUsd: comparison.totalCostUsd,
    frontierCostUsd: comparison.frontierCostUsd,
    costSavedPct: comparison.costSavedPct,
    peakTokPerSec
  };

  const anyLiveSucceeded =
    lanesList.some((l) => l.executionMode === "live") || cegisRepair?.executionMode === "live";
  const fallbackReasons = [
    ...new Set(
      [...lanesList.map((l) => l.fallbackReason), cegisRepair?.fallbackReason].filter(Boolean)
    )
  ];
  const liveFallback = resolvedExecutionMode === "live" && fallbackReasons.length > 0;
  const actualExecutionMode = anyLiveSucceeded
    ? "live"
    : liveFallback
      ? "replay-fallback"
      : "replay";

  const nexusConfig = generateNexusConfigs({
    routingMode: route.routingMode,
    servingTier: route.servingTier,
    loraModel: route.loraAdapter || "",
    preferredModel: winner?.modelId || "deepseek-v4p1-flash-1017-ultrafast",
    gatewayOrigin
  });

  const attestation = createVerificationAttestation({
    scenarioId: effectiveScenarioId,
    routingMode: route.routingMode,
    servingTier: route.servingTier,
    loraAdapter: route.loraAdapter,
    executionMode: actualExecutionMode,
    buggyCode: effectiveBuggyCode,
    baselineTests: effectiveBaselineTests,
    winner,
    cegisRoundsUsed,
    counterexamplesCaught,
    summaryMetrics
  });

  const completePayload = {
    scenarioId: effectiveScenarioId,
    routingMode: route.routingMode,
    servingTier: route.servingTier,
    loraAdapter: route.loraAdapter,
    executionMode: actualExecutionMode,
    liveFallback,
    fallbackReasons,
    route,
    baseline,
    winner,
    lanes: lanesList,
    cegisRepair,
    cegisRoundsUsed,
    counterexamplesCaught,
    summaryMetrics,
    nexusConfig,
    attestation
  };
  completePayload.postmortemMarkdown = generateIncidentPostmortem(completePayload, {
    title: scenario?.title || effectiveScenarioId
  });

  onEvent("complete", completePayload);
  return completePayload;
}

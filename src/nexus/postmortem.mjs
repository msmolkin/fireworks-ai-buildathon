import { MODELS } from "../contracts.mjs";

function formatTapPair(result) {
  if (!result) return "-";
  const passed = Number(result.passedCount ?? 0);
  const total = Number(result.totalCount ?? 0);
  return `${passed}/${total} ${result.passed ? "PASS" : "FAIL"}`;
}

/**
 * Generate a PR- and incident-review-ready Markdown postmortem from a completed CEGIS race.
 */
export function generateIncidentPostmortem(raceResult = {}, options = {}) {
  const scenarioId = raceResult.scenarioId || "custom";
  const title = options.title || raceResult.title || scenarioId;
  const winner = raceResult.winner || {};
  const repair = raceResult.cegisRepair || null;
  const lanes = Array.isArray(raceResult.lanes) ? raceResult.lanes : [];
  const metrics = raceResult.summaryMetrics || {};
  const attestation = raceResult.attestation || null;
  const route = raceResult.route || {};
  const decision = route.nexusDecision || {};

  const passedAll = Boolean(winner.passedAll);
  const verdict = passedAll ? "VERIFIED PASS (100% TAP)" : "INCOMPLETE / PARTIAL";
  const routingMode = raceResult.routingMode || route.routingMode || "open-weight";
  const servingTier = raceResult.servingTier || route.servingTier || "ultrafast";
  const loraAdapter = raceResult.loraAdapter || route.loraAdapter || null;
  const executionMode = raceResult.executionMode || "replay";
  const cegisRounds = Number(raceResult.cegisRoundsUsed ?? (repair ? 2 : 1));
  const counterexamplesCaught = Number(raceResult.counterexamplesCaught ?? 0);

  const winnerStrategy = winner.strategy || winner.lane || "unknown";
  const winnerModelLabel = MODELS[winner.modelId]?.label || winner.modelId || "unknown";
  const bundleSha = attestation?.digests?.bundleSha256 || "";
  const attestationId = attestation?.attestationId || "";

  const lines = [
    `# Flashpoint CEGIS Incident Postmortem: ${title}`,
    "",
    `- **Verdict**: ${verdict}`,
    `- **Scenario**: \`${scenarioId}\``,
    `- **Routing Track**: \`${routingMode}\` | **Serving Tier**: \`${servingTier === "spot" ? "spot (50% off)" : "ultrafast"}\`${loraAdapter ? ` | **Serverless LoRA**: \`${loraAdapter}\`` : ""}`,
    `- **Execution Mode**: \`${executionMode}\`${Array.isArray(raceResult.fallbackReasons) && raceResult.fallbackReasons.length > 0 ? ` (${raceResult.fallbackReasons[0]})` : ""}`,
    `- **Winning Candidate**: \`${winnerStrategy}\` via ${winnerModelLabel} (\`${winner.modelId || "unknown"}\`)`,
    `- **TAP Verification**: ${winner.totalTestsPassed ?? 0}/${winner.totalTestsRun ?? 0} tests passed across ${cegisRounds} CEGIS round${cegisRounds === 1 ? "" : "s"}`
  ];

  if (attestationId && bundleSha) {
    lines.push(`- **Attestation Receipt**: \`${attestationId}\` (SHA-256 \`${bundleSha}\`)`);
  }
  if (decision.securityAdvisory) {
    lines.push(`- **Security Advisory**: ${decision.securityAdvisory}`);
  }

  lines.push(
    "",
    "## Velocity & Cost Telemetry",
    "",
    "| Metric | Flashpoint 2-Round CEGIS | 45 tok/s Closed Frontier | Delta |",
    "| :--- | :--- | :--- | :--- |",
    `| Wall-clock verification | ${metrics.wallMs ?? 0} ms | ${metrics.legacyWallMs ?? 0} ms | **${metrics.speedupFactor ?? 0}x faster** |`,
    `| Peak stream throughput | ${Math.round(metrics.peakTokPerSec || 0)} tok/s | 45 tok/s | Ultra-fast speculative fan-out |`,
    `| Inference spend | $${metrics.totalCostUsd ?? 0} | $${metrics.frontierCostUsd ?? 0} | **${metrics.costSavedPct ?? 0}% saved** |`,
    `| Adversarial counterexamples caught | ${counterexamplesCaught} | 0 (single-shot unverified) | Prevented silent regression |`
  );

  if (repair) {
    lines.push(
      "",
      "## Round 2 CEGIS Counterexample Recovery",
      "",
      `- **Caught Counterexample**: ${repair.counterexampleCaught || "Adversarial edge case"}`,
      `- **Score Progression**: \`${repair.beforeScore || "caught"}\` -> \`${repair.afterScore || `${repair.totalTestsPassed ?? 0}/${repair.totalTestsRun ?? 0}`}\` (${repair.passedAll ? "VERIFIED" : "FAILED"})`,
      `- **Repair Rationale**: ${repair.rationale || "Micro-repair synthesized from failing TAP diagnostic."}`
    );
    if (repair.counterexampleDiagnostic) {
      lines.push("", "```text", String(repair.counterexampleDiagnostic).trim(), "```");
    }
  }

  if (lanes.length > 0) {
    lines.push(
      "",
      "## Speculative Lane Matrix",
      "",
      "| Lane | Model | Throughput | TTFT | Baseline TAP | Adversarial TAP | Diff Delta |",
      "| :--- | :--- | :--- | :--- | :--- | :--- | :--- |"
    );
    for (const lane of lanes) {
      const delta = lane.diff ? `+${lane.diff.additions ?? 0} / -${lane.diff.deletions ?? 0}` : "0 / 0";
      lines.push(
        `| \`${lane.strategy}\` | \`${lane.modelId}\` | ${Math.round(lane.tokPerSec || 0)} tok/s | ${Math.round(lane.ttftMs || 0)} ms | ${formatTapPair(lane.baselineResult)} | ${formatTapPair(lane.adversarialResult)} | ${delta} |`
      );
    }
    if (repair) {
      const rDelta = repair.diff ? `+${repair.diff.additions ?? 0} / -${repair.diff.deletions ?? 0}` : "0 / 0";
      lines.push(
        `| \`cegis_repair (R2)\` | \`${repair.modelId}\` | ${Math.round(repair.tokPerSec || 0)} tok/s | ${Math.round(repair.ttftMs || 0)} ms | ${formatTapPair(repair.baselineResult)} | ${formatTapPair(repair.adversarialResult)} | ${rDelta} |`
      );
    }
  }

  const unifiedDiff =
    winner.diff?.unifiedDiff ||
    winner.unifiedDiff ||
    repair?.diff?.unifiedDiff ||
    repair?.unifiedDiff ||
    "";
  lines.push(
    "",
    "## Verified Unified Diff",
    "",
    "```diff",
    unifiedDiff.trim() || "(no diff changes)",
    "```"
  );

  if (attestationId) {
    lines.push(
      "",
      "## Cryptographic Receipt Verification",
      "",
      "```bash",
      `flashpoint verify-receipt flashpoint-attestation-${String(scenarioId).replace(/[^a-zA-Z0-9_-]/g, "-")}.json`,
      "```"
    );
  }

  return lines.join("\n") + "\n";
}

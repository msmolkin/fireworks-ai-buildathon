import crypto from "node:crypto";

function sha256Hex(value) {
  return crypto
    .createHash("sha256")
    .update(String(value ?? ""), "utf8")
    .digest("hex");
}

/**
 * Create a deterministic SHA-256 verification attestation for a completed CEGIS race.
 */
export function createVerificationAttestation({
  scenarioId = "custom",
  routingMode = "open-weight",
  servingTier = "ultrafast",
  loraAdapter = null,
  executionMode = "replay",
  buggyCode = "",
  baselineTests = "",
  winner = null,
  cegisRoundsUsed = 1,
  counterexamplesCaught = 0,
  summaryMetrics = {}
} = {}) {
  const effectiveTier = servingTier === "spot" ? "spot" : "ultrafast";
  const effectiveLora = loraAdapter ? String(loraAdapter).trim() : null;
  const verifiedPatch = winner?.patchedCode || winner?.repairedCode || "";
  const buggyCodeSha256 = sha256Hex(buggyCode);
  const baselineTestsSha256 = sha256Hex(baselineTests);
  const verifiedPatchSha256 = sha256Hex(verifiedPatch);

  const winnerSummary = {
    strategy: winner?.strategy || null,
    modelId: winner?.modelId || null,
    apiModel: winner?.apiModel || null,
    testsPassed: winner?.totalTestsPassed ?? 0,
    testsRun: winner?.totalTestsRun ?? 0
  };
  const verified = Boolean(winner?.passedAll);

  const bundlePayload = {
    schemaVersion: "1.0",
    scenarioId,
    routingMode,
    executionMode,
    cegisRoundsUsed,
    counterexamplesCaught,
    verified,
    winner: winnerSummary,
    digests: {
      buggyCodeSha256,
      baselineTestsSha256,
      verifiedPatchSha256
    }
  };
  if (effectiveTier !== "ultrafast" || effectiveLora !== null) {
    bundlePayload.servingTier = effectiveTier;
    bundlePayload.loraAdapter = effectiveLora;
  }

  const canonicalBundle = JSON.stringify(bundlePayload);
  const bundleSha256 = sha256Hex(canonicalBundle);

  return {
    schemaVersion: "1.0",
    attestationId: `fp_att_${bundleSha256.slice(0, 16)}`,
    timestamp: new Date().toISOString(),
    scenarioId,
    routingMode,
    servingTier: effectiveTier,
    loraAdapter: effectiveLora,
    executionMode,
    cegisRoundsUsed,
    counterexamplesCaught,
    verified,
    winner: winnerSummary,
    digests: {
      buggyCodeSha256,
      baselineTestsSha256,
      verifiedPatchSha256,
      bundleSha256
    },
    metrics: summaryMetrics
  };
}

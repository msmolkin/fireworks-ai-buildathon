import crypto from "node:crypto";

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;

function sha256Hex(value) {
  return crypto
    .createHash("sha256")
    .update(String(value ?? ""), "utf8")
    .digest("hex");
}

function buildCanonicalBundlePayload({
  schemaVersion = "1.0",
  scenarioId = "custom",
  routingMode = "open-weight",
  servingTier = "ultrafast",
  loraAdapter = null,
  executionMode = "replay",
  cegisRoundsUsed = 1,
  counterexamplesCaught = 0,
  verified = false,
  winnerSummary = {},
  buggyCodeSha256 = "",
  baselineTestsSha256 = "",
  verifiedPatchSha256 = ""
}) {
  const effectiveTier = servingTier === "spot" ? "spot" : "ultrafast";
  const effectiveLora = loraAdapter ? String(loraAdapter).trim() : null;

  const bundlePayload = {
    schemaVersion,
    scenarioId,
    routingMode,
    executionMode,
    cegisRoundsUsed,
    counterexamplesCaught,
    verified: Boolean(verified),
    winner: {
      strategy: winnerSummary?.strategy || null,
      modelId: winnerSummary?.modelId || null,
      apiModel: winnerSummary?.apiModel || null,
      testsPassed: winnerSummary?.testsPassed ?? 0,
      testsRun: winnerSummary?.testsRun ?? 0
    },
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

  return {
    bundlePayload,
    effectiveTier,
    effectiveLora
  };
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

  const { bundlePayload, effectiveTier, effectiveLora } = buildCanonicalBundlePayload({
    schemaVersion: "1.0",
    scenarioId,
    routingMode,
    servingTier,
    loraAdapter,
    executionMode,
    cegisRoundsUsed,
    counterexamplesCaught,
    verified,
    winnerSummary,
    buggyCodeSha256,
    baselineTestsSha256,
    verifiedPatchSha256
  });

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

/**
 * Cryptographically verify a Flashpoint SHA-256 attestation receipt and optional source artifacts.
 */
export function verifyVerificationAttestation(attestation, inputs = {}) {
  const errors = [];

  if (!attestation || typeof attestation !== "object" || Array.isArray(attestation)) {
    return {
      valid: false,
      verifiedPass: false,
      attestationId: null,
      scenarioId: null,
      expectedBundleSha256: null,
      actualBundleSha256: null,
      checks: {
        schemaValid: false,
        bundleHashMatches: false,
        attestationIdMatches: false,
        buggyCodeHashMatches: null,
        baselineTestsHashMatches: null,
        verifiedPatchHashMatches: null
      },
      errors: ["Attestation receipt must be a JSON object."]
    };
  }

  const digests = attestation.digests && typeof attestation.digests === "object" ? attestation.digests : {};
  let schemaValid = true;

  if (attestation.schemaVersion !== "1.0") {
    schemaValid = false;
    errors.push(`Unsupported schemaVersion "${attestation.schemaVersion}" (expected "1.0").`);
  }
  if (typeof attestation.scenarioId !== "string" || !attestation.scenarioId.trim()) {
    schemaValid = false;
    errors.push("Missing or invalid scenarioId.");
  }
  if (!attestation.winner || typeof attestation.winner !== "object") {
    schemaValid = false;
    errors.push("Missing winner summary object.");
  }
  for (const field of [
    "buggyCodeSha256",
    "baselineTestsSha256",
    "verifiedPatchSha256",
    "bundleSha256"
  ]) {
    if (typeof digests[field] !== "string" || !SHA256_HEX_REGEX.test(digests[field])) {
      schemaValid = false;
      errors.push(`Invalid or missing SHA-256 digest: digests.${field}.`);
    }
  }

  const { bundlePayload } = buildCanonicalBundlePayload({
    schemaVersion: attestation.schemaVersion || "1.0",
    scenarioId: attestation.scenarioId,
    routingMode: attestation.routingMode,
    servingTier: attestation.servingTier || "ultrafast",
    loraAdapter: attestation.loraAdapter ?? null,
    executionMode: attestation.executionMode,
    cegisRoundsUsed: attestation.cegisRoundsUsed,
    counterexamplesCaught: attestation.counterexamplesCaught,
    verified: Boolean(attestation.verified),
    winnerSummary: attestation.winner || {},
    buggyCodeSha256: digests.buggyCodeSha256 || "",
    baselineTestsSha256: digests.baselineTestsSha256 || "",
    verifiedPatchSha256: digests.verifiedPatchSha256 || ""
  });

  const expectedBundleSha256 = sha256Hex(JSON.stringify(bundlePayload));
  const actualBundleSha256 = typeof digests.bundleSha256 === "string" ? digests.bundleSha256 : null;
  const bundleHashMatches = Boolean(actualBundleSha256 && expectedBundleSha256 === actualBundleSha256);
  if (!bundleHashMatches) {
    errors.push(
      `Bundle SHA-256 mismatch: expected ${expectedBundleSha256}, received ${actualBundleSha256 || "none"}.`
    );
  }

  const expectedAttestationId = `fp_att_${expectedBundleSha256.slice(0, 16)}`;
  const attestationIdMatches = attestation.attestationId === expectedAttestationId;
  if (!attestationIdMatches) {
    errors.push(
      `Attestation ID mismatch: expected ${expectedAttestationId}, received ${attestation.attestationId || "none"}.`
    );
  }

  let buggyCodeHashMatches = null;
  if (inputs && inputs.buggyCode !== undefined) {
    const computed = sha256Hex(inputs.buggyCode);
    buggyCodeHashMatches = computed === digests.buggyCodeSha256;
    if (!buggyCodeHashMatches) {
      errors.push(`buggyCode SHA-256 does not match receipt (${computed} !== ${digests.buggyCodeSha256}).`);
    }
  }

  let baselineTestsHashMatches = null;
  if (inputs && inputs.baselineTests !== undefined) {
    const candidates = Array.isArray(inputs.baselineTestsCandidates)
      ? inputs.baselineTestsCandidates
      : [inputs.baselineTests];
    baselineTestsHashMatches = candidates.some((c) => sha256Hex(c) === digests.baselineTestsSha256);
    if (!baselineTestsHashMatches) {
      const computed = sha256Hex(inputs.baselineTests);
      errors.push(
        `baselineTests SHA-256 does not match receipt (${computed} !== ${digests.baselineTestsSha256}).`
      );
    }
  }

  let verifiedPatchHashMatches = null;
  const providedPatch =
    inputs && (inputs.patchedCode !== undefined ? inputs.patchedCode : inputs.verifiedPatch);
  if (providedPatch !== undefined) {
    const computed = sha256Hex(providedPatch);
    verifiedPatchHashMatches = computed === digests.verifiedPatchSha256;
    if (!verifiedPatchHashMatches) {
      errors.push(
        `patchedCode SHA-256 does not match receipt (${computed} !== ${digests.verifiedPatchSha256}).`
      );
    }
  }

  const valid = schemaValid && errors.length === 0;
  return {
    valid,
    verifiedPass: valid && Boolean(attestation.verified),
    attestationId: attestation.attestationId || null,
    scenarioId: attestation.scenarioId || null,
    expectedBundleSha256,
    actualBundleSha256,
    checks: {
      schemaValid,
      bundleHashMatches,
      attestationIdMatches,
      buggyCodeHashMatches,
      baselineTestsHashMatches,
      verifiedPatchHashMatches
    },
    errors
  };
}

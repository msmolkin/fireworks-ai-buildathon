import { computeUnifiedDiff } from "./diff.mjs";
import { executeInSandbox } from "./runner.mjs";

/**
 * Reproduce the baseline failure against the unpatched incident code.
 */
export async function runBaseline({ buggyCode = "", baselineTests = "", timeoutMs = 2500 } = {}) {
  return executeInSandbox({
    code: buggyCode,
    testCode: baselineTests,
    timeoutMs
  });
}

/**
 * Verify a candidate patch against baseline and optional adversarial tests in parallel.
 */
export async function verifyCandidate({
  buggyCode = "",
  patchedCode = "",
  baselineTests = "",
  adversarialTests = "",
  timeoutMs = 2500
} = {}) {
  const startedAt = performance.now();
  const hasAdversarial = Boolean(String(adversarialTests || "").trim());

  const [baselineResult, adversarialResult] = await Promise.all([
    executeInSandbox({
      code: patchedCode,
      testCode: baselineTests,
      timeoutMs
    }),
    hasAdversarial
      ? executeInSandbox({
          code: patchedCode,
          testCode: adversarialTests,
          timeoutMs
        })
      : Promise.resolve(null)
  ]);

  const sandboxMs = Math.round((performance.now() - startedAt) * 100) / 100;
  const passedBaseline = Boolean(baselineResult?.passed);
  const passedAdversarial = adversarialResult ? Boolean(adversarialResult.passed) : true;
  const passedAll = passedBaseline && passedAdversarial;

  const totalTestsPassed =
    (baselineResult?.passedCount || 0) + (adversarialResult?.passedCount || 0);
  const totalTestsRun =
    (baselineResult?.totalCount || 0) + (adversarialResult?.totalCount || 0);

  const diff = computeUnifiedDiff(buggyCode, patchedCode);

  return {
    baselineResult,
    adversarialResult,
    passedBaseline,
    passedAdversarial,
    passedAll,
    totalTestsPassed,
    totalTestsRun,
    sandboxMs,
    diff
  };
}

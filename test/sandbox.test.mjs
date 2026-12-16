import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { computeUnifiedDiff } from "../src/sandbox/diff.mjs";
import { executeInSandbox } from "../src/sandbox/runner.mjs";
import { mutateCode } from "../src/sandbox/mutator.mjs";
import { runBaseline, verifyCandidate } from "../src/sandbox/verifier.mjs";
import { SCENARIOS, listScenarios, getScenarioById } from "../src/scenarios/index.mjs";

test("scenario registry exposes all 5 scenarios and supports lookup", () => {
  assert.equal(SCENARIOS.length, 5);
  const summaries = listScenarios();
  assert.deepEqual(
    summaries.map((s) => s.id),
    [
      "webhook-idempotency",
      "rate-limiter-drift",
      "sse-chunk-parser",
      "sql-null-filter",
      "dag-scheduler-lock"
    ]
  );
  assert.equal(getScenarioById("non-existent"), null);
  assert.equal(getScenarioById("webhook-idempotency")?.id, "webhook-idempotency");
});

test("computeUnifiedDiff computes accurate LCS hunks and line counts", () => {
  const before = "const a = 1;\nconst b = 2;\nconst c = 3;\n";
  const after = "const a = 1;\nconst b = 99;\nconst c = 3;\nconst d = 4;\n";
  const diff = computeUnifiedDiff(before, after, "example.mjs");

  assert.equal(diff.additions, 2);
  assert.equal(diff.deletions, 1);
  assert.equal(diff.changedLines, 3);
  assert.match(diff.unifiedDiff, /^--- a\/example\.mjs/m);
  assert.match(diff.unifiedDiff, /^\+\+\+ b\/example\.mjs/m);
  assert.match(diff.unifiedDiff, /^-const b = 2;/m);
  assert.match(diff.unifiedDiff, /^\+const b = 99;/m);

  const empty = computeUnifiedDiff(before, before);
  assert.equal(empty.changedLines, 0);
  assert.equal(empty.unifiedDiff, "");
});

test("executeInSandbox times out infinite loops, strips secrets, and avoids subtest double-counting", async () => {
  const prevKey = process.env.FIREWORKS_API_KEY;
  process.env.FIREWORKS_API_KEY = "fw_secret_should_not_leak";
  const isolatedRoot = await fs.mkdtemp(path.join(os.tmpdir(), "flashpoint-test-root-"));

  try {
    const loopRes = await executeInSandbox({
      code: "export function spin() { while (true) {} }",
      testCode: `import test from "node:test";
import { spin } from "./target.mjs";
test("hangs", () => { spin(); });
`,
      timeoutMs: 180,
      tmpRoot: isolatedRoot
    });

    assert.equal(loopRes.timedOut, true);
    assert.equal(loopRes.passed, false);

    const envRes = await executeInSandbox({
      code: "export function readSecret() { return process.env.FIREWORKS_API_KEY || null; }",
      testCode: `import test from "node:test";
import assert from "node:assert/strict";
import { readSecret } from "./target.mjs";
test("strips env", async (t) => {
  await t.test("subtest check", () => {
    assert.equal(readSecret(), null);
  });
});
test("second top-level", () => {
  assert.equal(1 + 1, 2);
});
`,
      tmpRoot: isolatedRoot
    });

    assert.equal(envRes.passed, true);
    assert.equal(envRes.totalCount, 2, "must count top-level TAP tests without subtest double-counting");
    assert.equal(envRes.passedCount, 2);
    assert.equal(envRes.failedCount, 0);

    const tmpEntries = await fs.readdir(isolatedRoot);
    const leftover = tmpEntries.filter((name) => name.startsWith("flashpoint-sbx-"));
    assert.equal(leftover.length, 0, "sandbox temp directories must be cleaned up");
  } finally {
    if (prevKey === undefined) delete process.env.FIREWORKS_API_KEY;
    else process.env.FIREWORKS_API_KEY = prevKey;
    await fs.rm(isolatedRoot, { recursive: true, force: true });
  }
});

for (const scenario of SCENARIOS) {
  test(`scenario [${scenario.id}]: baseline fails fast and all final candidates pass 100%`, async () => {
    const baseline = await runBaseline({
      buggyCode: scenario.buggyCode,
      baselineTests: scenario.baselineTests
    });

    assert.equal(baseline.passed, false, `${scenario.id} buggyCode must fail baselineTests`);
    assert.ok(baseline.failedCount >= 1);
    assert.ok(
      baseline.durationMs < 400,
      `${scenario.id} baseline failed too slowly (${baseline.durationMs}ms)`
    );

    const surgicalR1 = await verifyCandidate({
      buggyCode: scenario.buggyCode,
      patchedCode: scenario.candidates.surgical.patchedCode,
      baselineTests: scenario.baselineTests,
      adversarialTests: scenario.adversarialTests
    });
    assert.equal(
      surgicalR1.passedBaseline,
      true,
      `${scenario.id} surgical.patchedCode must pass baselineTests`
    );

    if (
      scenario.id === "webhook-idempotency" ||
      scenario.id === "rate-limiter-drift" ||
      scenario.id === "sse-chunk-parser"
    ) {
      assert.equal(
        surgicalR1.passedAdversarial,
        false,
        `${scenario.id} surgical.patchedCode must fail adversarialTests to trigger Round 2 CEGIS`
      );
      const failedCases = surgicalR1.adversarialResult.cases.filter((c) => !c.ok);
      assert.ok(failedCases.length >= 1);
      assert.ok(failedCases[0].diagnostic.length > 0);
    }

    const surgicalR2 = await verifyCandidate({
      buggyCode: scenario.buggyCode,
      patchedCode: scenario.candidates.surgical.repairedCode,
      baselineTests: scenario.baselineTests,
      adversarialTests: scenario.adversarialTests
    });
    assert.equal(
      surgicalR2.passedAll,
      true,
      `${scenario.id} surgical.repairedCode must pass 100% of baseline + adversarial`
    );

    const hardened = await verifyCandidate({
      buggyCode: scenario.buggyCode,
      patchedCode: scenario.candidates.hardened.patchedCode,
      baselineTests: scenario.baselineTests,
      adversarialTests: scenario.adversarialTests
    });
    assert.equal(
      hardened.passedAll,
      true,
      `${scenario.id} hardened.patchedCode must pass 100% of baseline + adversarial`
    );
    assert.ok(hardened.diff.changedLines > 0);

    const adversarial = await verifyCandidate({
      buggyCode: scenario.buggyCode,
      patchedCode: scenario.candidates.adversarial.patchedCode,
      baselineTests: scenario.baselineTests,
      adversarialTests: scenario.candidates.adversarial.adversarialTests
    });
    assert.equal(
      adversarial.passedAll,
      true,
      `${scenario.id} adversarial.patchedCode must pass 100% of baseline + adversarial`
    );

    // Verify live fault mutator breaks the hardened clean implementation
    const mutation = mutateCode(scenario.candidates.hardened.patchedCode);
    assert.equal(mutation.mutated, true, `${scenario.id} mutateCode must inject a fault`);
    assert.ok(mutation.lineNumber >= 1);
    assert.ok(mutation.diff.changedLines >= 1);

    const mutatedVerify = await verifyCandidate({
      buggyCode: scenario.candidates.hardened.patchedCode,
      patchedCode: mutation.mutatedCode,
      baselineTests: scenario.baselineTests,
      adversarialTests: scenario.adversarialTests
    });
    assert.equal(
      mutatedVerify.passedAll,
      false,
      `${scenario.id} mutated code (${mutation.description}) must fail sandbox verification`
    );
  });
}

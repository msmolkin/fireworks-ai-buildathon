import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getSelectedPatchData, isScenarioModified } from "../public/js/state.mjs";
import {
  renderLaneMatrix,
  renderLoraValidation,
  renderSuiteMatrix,
  renderTapLog
} from "../public/js/components.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");

function parseHexColor(hex) {
  const clean = hex.trim().replace(/^#/, "");
  assert.equal(clean.length, 6, `Expected 6-digit hex color, got ${hex}`);
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255
  ];
}

function relativeLuminance(hex) {
  const channels = parseHexColor(hex).map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractCssVar(css, varName) {
  const re = new RegExp(`${varName}\\s*:\\s*(#[0-9a-fA-F]{6})\\s*;`);
  const match = css.match(re);
  assert.ok(match, `Missing CSS variable ${varName}`);
  return match[1];
}

async function listFilesRecursive(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFilesRecursive(full)));
    } else {
      files.push(full);
    }
  }
  return files;
}

function createMockElement() {
  return {
    hidden: false,
    innerHTML: "",
    textContent: "",
    disabled: false,
    dataset: {},
    removeAttribute(attr) {
      if (attr.startsWith("data-")) {
        const key = attr
          .slice(5)
          .replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        delete this.dataset[key];
      }
    }
  };
}

test("WCAG AA contrast: --accent-ink meets >= 4.5:1 on white, surface, and subtle backgrounds", async () => {
  const css = await fs.readFile(path.join(PUBLIC_DIR, "css", "styles.css"), "utf8");
  const accentInk = extractCssVar(css, "--accent-ink");
  const bgSurface = extractCssVar(css, "--bg-surface");
  const bgSubtle = extractCssVar(css, "--bg-subtle");

  const whiteOnAccent = contrastRatio("#FFFFFF", accentInk);
  const accentOnSurface = contrastRatio(accentInk, bgSurface);
  const accentOnSubtle = contrastRatio(accentInk, bgSubtle);

  assert.ok(whiteOnAccent >= 4.5, `Expected #FFFFFF on ${accentInk} >= 4.5, got ${whiteOnAccent.toFixed(2)}`);
  assert.ok(accentOnSurface >= 4.5, `Expected ${accentInk} on ${bgSurface} >= 4.5, got ${accentOnSurface.toFixed(2)}`);
  assert.ok(accentOnSubtle >= 4.5, `Expected ${accentInk} on ${bgSubtle} >= 4.5, got ${accentOnSubtle.toFixed(2)}`);

  assert.match(css, /\.btn-primary\s*\{[^}]*background-color:\s*var\(--accent-ink\)/s);
  assert.match(css, /\.tour-step-counter\s*\{[^}]*color:\s*var\(--accent-ink\)/s);
  assert.match(css, /\.metric-val-accent\s*\{[^}]*color:\s*var\(--accent-ink\)/s);
  assert.match(css, /\.roi-metric-value\.metric-val-accent\s*\{[^}]*color:\s*var\(--accent-ink\)/s);
  assert.match(css, /\.lane-model\[data-escalated="true"\]\s*\{[^}]*color:\s*var\(--accent-ink\)/s);
});

test("CSS craft discipline: zero transition:all, zero < 13px font-size, reduced-motion & responsive rules", async () => {
  const css = await fs.readFile(path.join(PUBLIC_DIR, "css", "styles.css"), "utf8");
  const html = await fs.readFile(path.join(PUBLIC_DIR, "index.html"), "utf8");

  assert.equal(/transition\s*:\s*all\b|transition-all/i.test(css), false, "CSS must not use transition: all");
  assert.match(css, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)/);

  const fontSizes = [...css.matchAll(/font-size\s*:\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.ok(fontSizes.length > 0);
  for (const val of fontSizes) {
    if (val.endsWith("px")) {
      const px = parseFloat(val);
      assert.ok(px >= 13, `Found font-size < 13px: ${val}`);
    } else if (val.endsWith("rem")) {
      const rem = parseFloat(val);
      assert.ok(rem >= 0.8125, `Found font-size < 0.8125rem (13px): ${val}`);
    } else if (val.startsWith("var(")) {
      assert.match(val, /^var\(--text-(sm|md|lg)\)$/);
    }
  }

  assert.match(css, /\.scenario-select\s*\{[^}]*min-width:\s*0;[^}]*width:\s*100%;[^}]*max-width:\s*320px;/s);
  assert.match(css, /@media\s*\(max-width:\s*600px\)[\s\S]*\.tab-btn\s*\{[^}]*border-bottom:\s*1px solid var\(--border-hairline\);/s);
  assert.match(html, /id="lora-validation-msg"[^>]*aria-live="polite"[^>]*hidden/);
});

test("Public UI copy contains zero em-dashes or spaced en-dashes", async () => {
  const files = await listFilesRecursive(PUBLIC_DIR);
  assert.ok(files.length >= 5);
  for (const file of files) {
    const content = await fs.readFile(file, "utf8");
    assert.equal(content.includes("—"), false, `Em-dash found in ${path.relative(ROOT_DIR, file)}`);
    assert.equal(content.includes(" – "), false, `Spaced en-dash found in ${path.relative(ROOT_DIR, file)}`);
  }
});

test("state.mjs: getSelectedPatchData prioritizes race/lane over mutationNotice and detects modified scenarios", () => {
  const mutationNotice = {
    lineNumber: 12,
    description: "Replaced >= with >",
    diff: { unifiedDiff: "--- a\n+++ b\n@@ -1 +1 @@\n-a\n+b", additions: 1, deletions: 1 }
  };

  // Before race: returns mutationNotice
  const preRace = getSelectedPatchData({
    selectedLaneKey: null,
    winner: null,
    cegisRepair: null,
    lanes: {},
    mutationNotice
  });
  assert.equal(preRace.key, "mutation");
  assert.equal(preRace.unifiedDiff, mutationNotice.diff.unifiedDiff);

  // When both mutationNotice and winner exist: returns winner (never stuck on mutationNotice)
  const postRaceWinner = getSelectedPatchData({
    selectedLaneKey: null,
    winner: {
      strategy: "hardened",
      label: "Root-cause & rollback hardening",
      modelId: "kimi-k3p1-pro-ultrafast",
      patchedCode: "export const ok = true;",
      diff: { unifiedDiff: "--- a\n+++ b\n+fixed", additions: 1, deletions: 0 },
      passedAll: true
    },
    cegisRepair: null,
    lanes: {},
    mutationNotice
  });
  assert.equal(postRaceWinner.key, "hardened");
  assert.equal(postRaceWinner.passedAll, true);

  // When selectedLaneKey is clicked even if mutationNotice were present: returns selected lane
  const clickedLane = getSelectedPatchData({
    selectedLaneKey: "adversarial",
    winner: { strategy: "hardened", modelId: "kimi", patchedCode: "x", diff: { unifiedDiff: "w" } },
    cegisRepair: null,
    lanes: {
      adversarial: {
        label: "Adversarial breaker",
        modelId: "glm-fast-latest",
        patchedCode: "export const adv = 1;",
        diff: { unifiedDiff: "--- a\n+++ b\n+adv" },
        passedAll: true
      }
    },
    mutationNotice
  });
  assert.equal(clickedLane.key, "adversarial");
  assert.equal(clickedLane.modelId, "glm-fast-latest");

  // Scenario modification detection
  const baseState = {
    selectedScenarioId: "webhook-idempotency",
    scenarioBaseline: {
      id: "webhook-idempotency",
      buggyCode: "line1\nline2",
      baselineTests: "test1\ntest2"
    },
    editorCode: "line1\r\nline2",
    editorTests: "test1\ntest2"
  };
  assert.equal(isScenarioModified(baseState), false);
  assert.equal(isScenarioModified({ ...baseState, editorCode: "line1\nmutated" }), true);
  assert.equal(isScenarioModified({ ...baseState, editorTests: "test1\nmodified" }), true);
  assert.equal(isScenarioModified({ ...baseState, selectedScenarioId: "custom", editorCode: "anything" }), false);
});

test("components.mjs: renderTapLog includes adversarial lane, renderSuiteMatrix includes winnerStrategy, renderLoraValidation validates LoRA IDs, renderLaneMatrix sets aria-selected", () => {
  // 1. renderTapLog includes adversarial lane
  const tapEl = createMockElement();
  renderTapLog(
    tapEl,
    { passed: false, passedCount: 1, totalCount: 3, durationMs: 42, cases: [{ ok: false, name: "baseline fail" }] },
    {
      surgical: { modelId: "deepseek-v4p1-flash-1017-ultrafast", baselineResult: { passed: true, passedCount: 3, totalCount: 3 }, adversarialResult: { passed: false, passedCount: 1, totalCount: 2, cases: [] } },
      hardened: { modelId: "kimi-k3p1-pro-ultrafast", baselineResult: { passed: true, passedCount: 3, totalCount: 3 }, adversarialResult: { passed: true, passedCount: 2, totalCount: 2, cases: [] } },
      adversarial: {
        modelId: "glm-fast-latest",
        baselineResult: { passed: true, passedCount: 3, totalCount: 3 },
        adversarialResult: {
          passed: true,
          passedCount: 2,
          totalCount: 2,
          cases: [{ ok: true, name: "cycle detection stress test" }]
        }
      }
    },
    null
  );
  assert.match(tapEl.innerHTML, /Round 1 Adversarial Breaker \(glm-fast-latest\)/);
  assert.match(tapEl.innerHTML, /cycle detection stress test/);

  // 2. renderSuiteMatrix shows winnerStrategy · winnerModelId
  const tbodyEl = createMockElement();
  const statusEl = createMockElement();
  const runBtnEl = createMockElement();
  renderSuiteMatrix(
    tbodyEl,
    statusEl,
    runBtnEl,
    [{ id: "dag-scheduler-lock", title: "DAG scheduler", domain: "Concurrency" }],
    [
      {
        scenarioId: "dag-scheduler-lock",
        status: "complete",
        winnerStrategy: "adversarial",
        winnerModelId: "glm-fast-latest",
        cegisRoundsUsed: 1,
        counterexamplesCaught: 0,
        peakTokPerSec: 1320,
        wallMs: 680,
        speedupFactor: 15.1,
        testsPassed: 5,
        testsRun: 5,
        passedAll: true,
        attestationSha256: "abcdef123456"
      }
    ],
    false,
    null,
    ""
  );
  assert.match(tbodyEl.innerHTML, /adversarial · glm-fast-latest/);

  // 3. renderLoraValidation distinguishes empty, valid, and invalid IDs
  const loraEl = createMockElement();
  renderLoraValidation(loraEl, "");
  assert.equal(loraEl.hidden, true);
  assert.equal(loraEl.dataset.state, undefined);

  renderLoraValidation(loraEl, "accounts/my-org/models/cwe-repair-lora");
  assert.equal(loraEl.hidden, false);
  assert.equal(loraEl.dataset.state, "valid");
  assert.match(loraEl.textContent, /Active on Lane A/);

  renderLoraValidation(loraEl, "bad-lora-format");
  assert.equal(loraEl.hidden, false);
  assert.equal(loraEl.dataset.state, "invalid");
  assert.match(loraEl.textContent, /Invalid adapter format/);

  // 4. renderLaneMatrix sets aria-selected accurately
  const laneBody = createMockElement();
  renderLaneMatrix(
    laneBody,
    {
      surgical: { label: "Surgical", modelId: "deepseek-v4p1-flash-1017-ultrafast", status: "done" },
      hardened: { label: "Hardened", modelId: "kimi-k3p1-pro-ultrafast", status: "done" },
      adversarial: { label: "Breaker", modelId: "glm-fast-latest", status: "done" }
    },
    "adversarial",
    { strategy: "adversarial", passedAll: true }
  );
  assert.match(laneBody.innerHTML, /data-lane-key="adversarial"[^>]*aria-selected="true"/);
  assert.match(laneBody.innerHTML, /data-lane-key="surgical"[^>]*aria-selected="false"/);
});

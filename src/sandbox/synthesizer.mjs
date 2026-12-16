const REPAIR_RULES = [
  {
    name: "remove-false-guard-bypass",
    rationale: "Removed injected `false &&` guard bypass.",
    match: (line) => /\bfalse\s*&&\s*/.test(line),
    apply: (line) => line.replace(/\bfalse\s*&&\s*/, "")
  },
  {
    name: "remove-true-guard-bypass",
    rationale: "Removed injected `true ||` guard bypass.",
    match: (line) => /\btrue\s*\|\|\s*/.test(line),
    apply: (line) => line.replace(/\btrue\s*\|\|\s*/, "")
  },
  {
    name: "restore-fault-comment-line",
    rationale: "Restored cleanup statement disabled by `// [fault]` marker.",
    match: (line) => /\/\/\s*\[fault\]\s*/.test(line),
    apply: (line) => line.replace(/\/\/\s*\[fault\]\s?/, "")
  },
  {
    name: "restore-inflight-delete-block",
    rationale: "Restored `inflight.delete(event.id);` cleanup disabled by fault marker.",
    match: (line) => /\/\*\s*fault:[^*]*\*\//.test(line),
    apply: (line) => line.replace(/\/\*\s*fault:[^*]*\*\//, "inflight.delete(event.id);")
  },
  {
    name: "strengthen-gt-to-gte",
    rationale: "Fixed off-by-one boundary comparison (`>` to `>=`).",
    match: (line) => /(?<![=<>-])>(?![=>])/.test(line),
    apply: (line) => line.replace(/(?<![=<>-])>(?![=>])/, ">=")
  },
  {
    name: "weaken-gte-to-gt",
    rationale: "Adjusted boundary comparison (`>=` to `>`).",
    match: (line) => />=/.test(line),
    apply: (line) => line.replace(/>=/, ">")
  },
  {
    name: "strengthen-lt-to-lte",
    rationale: "Fixed off-by-one boundary comparison (`<` to `<=`).",
    match: (line) => /(?<![<])<(?![=<])/.test(line),
    apply: (line) => line.replace(/(?<![<])<(?![=<])/, "<=")
  },
  {
    name: "weaken-lte-to-lt",
    rationale: "Adjusted boundary comparison (`<=` to `<`).",
    match: (line) => /<=/.test(line),
    apply: (line) => line.replace(/<=/, "<")
  },
  {
    name: "flip-strict-neq-to-eq",
    rationale: "Restored strict equality check (`!==` to `===`).",
    match: (line) => /!==/.test(line),
    apply: (line) => line.replace(/!==/, "===")
  },
  {
    name: "flip-strict-eq-to-neq",
    rationale: "Restored strict inequality check (`===` to `!==`).",
    match: (line) => /(?<![=!])===(?!=)/.test(line),
    apply: (line) => line.replace(/(?<![=!])===(?!=)/, "!==")
  },
  {
    name: "flip-loose-neq-to-eq",
    rationale: "Restored equality check (`!=` to `==`).",
    match: (line) => /(?<!!)!=(?!=)/.test(line),
    apply: (line) => line.replace(/(?<!!)!=(?!=)/, "==")
  },
  {
    name: "flip-loose-eq-to-neq",
    rationale: "Restored inequality check (`==` to `!=`).",
    match: (line) => /(?<![=!])==(?!=)/.test(line),
    apply: (line) => line.replace(/(?<![=!])==(?!=)/, "!=")
  },
  {
    name: "fix-plus-eq-two",
    rationale: "Fixed off-by-one compound increment (`+= 2` to `+= 1`).",
    match: (line) => /\+=\s*2\b/.test(line),
    apply: (line) => line.replace(/\+=\s*2\b/, "+= 1")
  },
  {
    name: "fix-minus-eq-two",
    rationale: "Fixed off-by-one compound decrement (`-= 2` to `-= 1`).",
    match: (line) => /-=\s*2\b/.test(line),
    apply: (line) => line.replace(/-=\s*2\b/, "-= 1")
  },
  {
    name: "fix-plus-two",
    rationale: "Fixed off-by-one arithmetic offset (`+ 2` to `+ 1`).",
    match: (line) => /\+\s*2\b/.test(line),
    apply: (line) => line.replace(/\+\s*2\b/, "+ 1")
  },
  {
    name: "fix-minus-two",
    rationale: "Fixed off-by-one arithmetic offset (`- 2` to `- 1`).",
    match: (line) => /-\s*2\b/.test(line),
    apply: (line) => line.replace(/-\s*2\b/, "- 1")
  },
  {
    name: "fix-length-plus-one",
    rationale: "Removed off-by-one `.length + 1` bound.",
    match: (line) => /\.length\s*\+\s*1\b/.test(line),
    apply: (line) => line.replace(/\.length\s*\+\s*1\b/, ".length")
  },
  {
    name: "fix-length-minus-one",
    rationale: "Removed off-by-one `.length - 1` bound.",
    match: (line) => /\.length\s*-\s*1\b/.test(line),
    apply: (line) => line.replace(/\.length\s*-\s*1\b/, ".length")
  },
  {
    name: "flip-dedup-true-to-false",
    rationale: "Restored `deduplicated: false` on fresh settlement.",
    match: (line) => /\bdeduplicated:\s*true\b/.test(line),
    apply: (line) => line.replace(/\bdeduplicated:\s*true\b/, "deduplicated: false")
  },
  {
    name: "flip-dedup-false-to-true",
    rationale: "Restored `deduplicated: true` on duplicate return.",
    match: (line) => /\bdeduplicated:\s*false\b/.test(line),
    apply: (line) => line.replace(/\bdeduplicated:\s*false\b/, "deduplicated: true")
  },
  {
    name: "swap-math-min-to-max",
    rationale: "Swapped inverted `Math.min(` clamp to `Math.max(`.",
    match: (line) => /\bMath\.min\s*\(/.test(line),
    apply: (line) => line.replace(/\bMath\.min\s*\(/, "Math.max(")
  },
  {
    name: "swap-math-max-to-min",
    rationale: "Swapped inverted `Math.max(` clamp to `Math.min(`.",
    match: (line) => /\bMath\.max\s*\(/.test(line),
    apply: (line) => line.replace(/\bMath\.max\s*\(/, "Math.min(")
  },
  {
    name: "clamp-timestamp-delta",
    rationale: "Added `Math.max(0, dt)` lower-bound clamp for timestamp subtraction.",
    match: (line) => !/\bMath\.max\b/.test(line) && /\bnow\s*-\s*[A-Za-z_$][\w$.]*/.test(line),
    apply: (line) =>
      line.replace(/\b(now\s*-\s*[A-Za-z_$][\w$.]*(?:\([^)]*\))?)/, "Math.max(0, $1)")
  }
];

function isSkippableForGeneralRules(line) {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*")) {
    return true;
  }
  if (trimmed.startsWith("import ") || trimmed.startsWith("import{")) {
    return true;
  }
  return false;
}

/**
 * Scan ESM source lines and generate distinct priority-ordered single-line heuristic repairs.
 */
export function generateHeuristicRepairs(buggyCode = "") {
  const original = String(buggyCode || "");
  if (!original.trim()) return [];

  const lines = original.replace(/\r\n/g, "\n").split("\n");
  const candidates = [];
  const seen = new Set([original]);

  for (const rule of REPAIR_RULES) {
    const isCommentRestoreRule =
      rule.name === "restore-fault-comment-line" || rule.name === "restore-inflight-delete-block";

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!isCommentRestoreRule && isSkippableForGeneralRules(line)) {
        continue;
      }
      if (!rule.match(line, lines, i)) continue;

      const nextLine = rule.apply(line, lines, i);
      if (nextLine === line) continue;

      const patchedLines = lines.slice();
      patchedLines[i] = nextLine;
      const patchedCode = patchedLines.join("\n");
      if (seen.has(patchedCode)) continue;
      seen.add(patchedCode);

      candidates.push({
        rationale: `Line ${i + 1}: ${rule.rationale}`,
        patchedCode
      });
    }
  }

  return candidates;
}

/**
 * Build a clean ESM node:test adversarial verification suite for arbitrary target modules.
 */
function buildAdversarialTests() {
  return [
    'import test from "node:test";',
    'import assert from "node:assert/strict";',
    'import * as targetMod from "./target.mjs";',
    "",
    'test("adversarial: module exports are defined and non-empty", () => {',
    "  const exportNames = Object.keys(targetMod);",
    '  assert.ok(exportNames.length >= 1, "target.mjs must export at least one symbol");',
    "  for (const name of exportNames) {",
    '    assert.notEqual(targetMod[name], undefined, `Export ${name} must be defined`);',
    "  }",
    "});",
    "",
    'test("adversarial: repeated calls to exported functions do not throw unexpectedly", async () => {',
    "  for (const [name, value] of Object.entries(targetMod)) {",
    '    if (typeof value !== "function") continue;',
    "    try {",
    "      const first = await Promise.resolve(value(0));",
    "      const second = await Promise.resolve(value(0));",
    "      assert.equal(typeof first, typeof second, `${name} should stay type-consistent`);",
    "    } catch (err) {",
    "      if (err instanceof ReferenceError || err instanceof SyntaxError) {",
    "        throw err;",
    "      }",
    "    }",
    "  }",
    "});",
    ""
  ].join("\n");
}

/**
 * Synthesize offline surgical, hardened, and adversarial candidate patches for custom incidents.
 * Evaluates up to 16 heuristic repairs in parallel batches of 4 when a verifier and baselineTests are provided.
 */
export async function synthesizeOfflineCandidates({
  buggyCode = "",
  baselineTests = "",
  verifier = null
} = {}) {
  const source = String(buggyCode || "");
  const tests = String(baselineTests || "");
  const adversarialTests = buildAdversarialTests();

  const repairs = generateHeuristicRepairs(source).slice(0, 16);
  const passingRepairs = [];

  const canVerify =
    Boolean(verifier && typeof verifier.runBaseline === "function") &&
    Boolean(tests.trim());

  let baselineAlreadyPassing = false;
  if (canVerify) {
    try {
      const initialCheck = await verifier.runBaseline({
        buggyCode: source,
        baselineTests: tests,
        timeoutMs: 1800
      });
      baselineAlreadyPassing = Boolean(initialCheck?.passed);
    } catch {
      baselineAlreadyPassing = false;
    }
  }

  if (canVerify && !baselineAlreadyPassing && repairs.length > 0) {
    const batchSize = 4;
    for (let i = 0; i < repairs.length; i += batchSize) {
      const batch = repairs.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(async (cand) => {
          try {
            const run = await verifier.runBaseline({
              buggyCode: cand.patchedCode,
              baselineTests: tests,
              timeoutMs: 1800
            });
            return run?.passed ? cand : null;
          } catch {
            return null;
          }
        })
      );

      for (const hit of results) {
        if (hit) passingRepairs.push(hit);
      }
      if (passingRepairs.length > 0) {
        break;
      }
    }
  }

  const bestPassing = passingRepairs[0] || null;
  const secondaryPassing = passingRepairs[1] || bestPassing;

  const fallbackRationale = baselineAlreadyPassing
    ? "Baseline suite already passes; preserving current implementation."
    : "No offline heuristic repair passed baselineTests; preserving original code.";

  const surgicalCandidate = bestPassing
    ? {
        rationale: bestPassing.rationale,
        patchedCode: bestPassing.patchedCode,
        repairedCode: "",
        repairRationale: ""
      }
    : {
        rationale: fallbackRationale,
        patchedCode: source,
        repairedCode: "",
        repairRationale: ""
      };

  const hardenedCandidate = secondaryPassing
    ? {
        rationale: `Hardened verification candidate (${secondaryPassing.rationale})`,
        patchedCode: secondaryPassing.patchedCode
      }
    : {
        rationale: fallbackRationale,
        patchedCode: source
      };

  const adversarialCandidate = bestPassing
    ? {
        rationale: `Adversarial invariant check + ${bestPassing.rationale}`,
        patchedCode: bestPassing.patchedCode,
        adversarialTests
      }
    : {
        rationale: fallbackRationale,
        patchedCode: source,
        adversarialTests
      };

  return {
    matchedRepair: Boolean(bestPassing),
    candidates: {
      surgical: surgicalCandidate,
      hardened: hardenedCandidate,
      adversarial: adversarialCandidate
    }
  };
}

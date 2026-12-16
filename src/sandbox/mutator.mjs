import { computeUnifiedDiff } from "./diff.mjs";

const MUTATION_RULES = [
  {
    name: "remove-inflight-delete",
    description: "Removed inflight.delete() lock eviction",
    match: (line) => /\binflight\.delete\s*\([^)]*\)/.test(line),
    apply: (line) =>
      line.replace(
        /(\s*)(.*\binflight\.delete\s*\([^)]*\);?)/,
        "$1/* fault: removed inflight.delete */"
      )
  },
  {
    name: "remove-finally-cleanup",
    description: "Commented out finally cleanup call",
    match: (line, lines, idx) => {
      if (!/\.(delete|clear|release|unlock)\s*\(/.test(line)) return false;
      for (let back = idx; back >= Math.max(0, idx - 3); back -= 1) {
        if (/\bfinally\b/.test(lines[back])) return true;
      }
      return false;
    },
    apply: (line) => line.replace(/^(\s*)(.*)$/, "$1// [fault] $2")
  },
  {
    name: "drop-math-max-zero",
    description: "Removed Math.max(0, ...) lower-bound clamp",
    match: (line) => /\bMath\.max\s*\(\s*0\s*,/.test(line),
    apply: (line) => line.replace(/\bMath\.max\s*\(\s*0\s*,/, "(")
  },
  {
    name: "invert-math-min",
    description: "Inverted Math.min(...) upper-bound clamp to Math.max(...)",
    match: (line) => /\bMath\.min\s*\(/.test(line),
    apply: (line) => line.replace(/\bMath\.min\s*\(/, "Math.max(")
  },
  {
    name: "invert-math-max",
    description: "Inverted Math.max(...) clamp to Math.min(...)",
    match: (line) => /\bMath\.max\s*\(/.test(line),
    apply: (line) => line.replace(/\bMath\.max\s*\(/, "Math.min(")
  },
  {
    name: "invert-strict-eq",
    description: "Inverted strict equality operator (=== to !==)",
    match: (line) => /(?<![=!])===(?!=)/.test(line),
    apply: (line) => line.replace(/(?<![=!])===(?!=)/, "!==")
  },
  {
    name: "invert-strict-neq",
    description: "Inverted strict inequality operator (!== to ===)",
    match: (line) => /!==/.test(line),
    apply: (line) => line.replace(/!==/, "===")
  },
  {
    name: "weaken-gte",
    description: "Weakened boundary comparison (>= to >)",
    match: (line) => />=/.test(line),
    apply: (line) => line.replace(/>=/, ">")
  },
  {
    name: "weaken-lte",
    description: "Weakened boundary comparison (<= to <)",
    match: (line) => /<=/.test(line),
    apply: (line) => line.replace(/<=/, "<")
  },
  {
    name: "increment-step-fault",
    description: "Mutated counter increment (+= 1 to += 2)",
    match: (line) => /\+=\s*1\b/.test(line),
    apply: (line) => line.replace(/\+=\s*1\b/, "+= 2")
  },
  {
    name: "bypass-inflight-dedup",
    description: "Disabled inflight.has() concurrency deduplication guard",
    match: (line) => /\bif\s*\(\s*inflight\.has\s*\(/.test(line),
    apply: (line) => line.replace(/\bif\s*\(\s*inflight\.has\s*\(/, "if (false && inflight.has(")
  },
  {
    name: "flip-dedup-flag",
    description: "Inverted deduplicated: false flag to true on fresh settlement",
    match: (line) => /\bdeduplicated:\s*false\b/.test(line),
    apply: (line) => line.replace(/\bdeduplicated:\s*false\b/, "deduplicated: true")
  },
  {
    name: "off-by-one-plus",
    description: "Introduced off-by-one arithmetic fault (+ 1 to + 2)",
    match: (line) => /\+\s*1\b/.test(line),
    apply: (line) => line.replace(/\+\s*1\b/, "+ 2")
  },
  {
    name: "off-by-one-minus",
    description: "Introduced off-by-one arithmetic fault (- 1 to - 2)",
    match: (line) => /-\s*1\b/.test(line),
    apply: (line) => line.replace(/-\s*1\b/, "- 2")
  }
];

function isSkippableLine(line) {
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
 * Collect up to `maxCandidates` deterministic single-line semantic fault mutations.
 */
export function listCandidateMutations(sourceCode = "", maxCandidates = 12) {
  const original = String(sourceCode);
  const lines = original.replace(/\r\n/g, "\n").split("\n");
  const candidates = [];
  const seen = new Set();

  for (const rule of MUTATION_RULES) {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (isSkippableLine(line)) continue;
      if (!rule.match(line, lines, i)) continue;

      const nextLine = rule.apply(line, lines, i);
      if (nextLine === line) continue;

      const mutatedLines = lines.slice();
      mutatedLines[i] = nextLine;
      const mutatedCode = mutatedLines.join("\n");
      if (seen.has(mutatedCode)) continue;
      seen.add(mutatedCode);

      candidates.push({
        mutated: true,
        mutatedCode,
        description: rule.description,
        lineNumber: i + 1,
        diff: computeUnifiedDiff(original, mutatedCode)
      });

      if (candidates.length >= maxCandidates) {
        return candidates;
      }
    }
  }

  return candidates;
}

/**
 * Deterministically inject a single-line semantic fault into ESM source code.
 */
export function mutateCode(sourceCode = "") {
  const original = String(sourceCode);
  const [first] = listCandidateMutations(original, 1);
  if (first) return first;

  return {
    mutated: false,
    mutatedCode: original,
    description: "No deterministic fault pattern matched",
    lineNumber: null,
    diff: computeUnifiedDiff(original, original)
  };
}

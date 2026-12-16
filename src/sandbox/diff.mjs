/**
 * Pure-JS unified diff engine built on Longest Common Subsequence (LCS).
 */

function splitLines(text) {
  if (!text) return [];
  const normalized = String(text).replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

/**
 * Compute Myers/DP LCS operations over trimmed middle slices of two line arrays.
 * Returns array of { type: "equal" | "del" | "add", line: string, oldLine: number | null, newLine: number | null }.
 */
function diffLines(oldLines, newLines) {
  let start = 0;
  while (
    start < oldLines.length &&
    start < newLines.length &&
    oldLines[start] === newLines[start]
  ) {
    start += 1;
  }

  let oldEnd = oldLines.length - 1;
  let newEnd = newLines.length - 1;
  while (
    oldEnd >= start &&
    newEnd >= start &&
    oldLines[oldEnd] === newLines[newEnd]
  ) {
    oldEnd -= 1;
    newEnd -= 1;
  }

  const ops = [];
  for (let i = 0; i < start; i += 1) {
    ops.push({ type: "equal", line: oldLines[i], oldLine: i + 1, newLine: i + 1 });
  }

  const midOld = oldLines.slice(start, oldEnd + 1);
  const midNew = newLines.slice(start, newEnd + 1);
  const m = midOld.length;
  const n = midNew.length;

  // Guard memory for unusually large inputs while staying exact for typical files.
  if (m * n > 2_000_000) {
    for (let i = 0; i < m; i += 1) {
      ops.push({ type: "del", line: midOld[i], oldLine: start + i + 1, newLine: null });
    }
    for (let j = 0; j < n; j += 1) {
      ops.push({ type: "add", line: midNew[j], oldLine: null, newLine: start + j + 1 });
    }
  } else {
    const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
    for (let i = m - 1; i >= 0; i -= 1) {
      const row = dp[i];
      const nextRow = dp[i + 1];
      for (let j = n - 1; j >= 0; j -= 1) {
        if (midOld[i] === midNew[j]) {
          row[j] = nextRow[j + 1] + 1;
        } else {
          row[j] = nextRow[j] >= row[j + 1] ? nextRow[j] : row[j + 1];
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midOld[i] === midNew[j]) {
        ops.push({
          type: "equal",
          line: midOld[i],
          oldLine: start + i + 1,
          newLine: start + j + 1
        });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ type: "del", line: midOld[i], oldLine: start + i + 1, newLine: null });
        i += 1;
      } else {
        ops.push({ type: "add", line: midNew[j], oldLine: null, newLine: start + j + 1 });
        j += 1;
      }
    }
    while (i < m) {
      ops.push({ type: "del", line: midOld[i], oldLine: start + i + 1, newLine: null });
      i += 1;
    }
    while (j < n) {
      ops.push({ type: "add", line: midNew[j], oldLine: null, newLine: start + j + 1 });
      j += 1;
    }
  }

  const suffixCount = oldLines.length - 1 - oldEnd;
  for (let k = 0; k < suffixCount; k += 1) {
    const oi = oldEnd + 1 + k;
    const ni = newEnd + 1 + k;
    ops.push({ type: "equal", line: oldLines[oi], oldLine: oi + 1, newLine: ni + 1 });
  }

  return ops;
}

/**
 * Compute a standard unified diff between two code strings.
 */
export function computeUnifiedDiff(originalCode = "", patchedCode = "", filename = "target.mjs") {
  const oldLines = splitLines(originalCode);
  const newLines = splitLines(patchedCode);
  const ops = diffLines(oldLines, newLines);

  let additions = 0;
  let deletions = 0;
  for (const op of ops) {
    if (op.type === "add") additions += 1;
    if (op.type === "del") deletions += 1;
  }
  const changedLines = additions + deletions;

  if (changedLines === 0) {
    return {
      unifiedDiff: "",
      additions: 0,
      deletions: 0,
      changedLines: 0
    };
  }

  const context = 3;
  const changeIndices = [];
  for (let idx = 0; idx < ops.length; idx += 1) {
    if (ops[idx].type !== "equal") changeIndices.push(idx);
  }

  const hunks = [];
  let hunkStart = Math.max(0, changeIndices[0] - context);
  let hunkEnd = Math.min(ops.length - 1, changeIndices[0] + context);

  for (let k = 1; k < changeIndices.length; k += 1) {
    const nextStart = Math.max(0, changeIndices[k] - context);
    const nextEnd = Math.min(ops.length - 1, changeIndices[k] + context);
    if (nextStart <= hunkEnd + 1) {
      hunkEnd = nextEnd;
    } else {
      hunks.push([hunkStart, hunkEnd]);
      hunkStart = nextStart;
      hunkEnd = nextEnd;
    }
  }
  hunks.push([hunkStart, hunkEnd]);

  const out = [`--- a/${filename}`, `+++ b/${filename}`];

  for (const [hStart, hEnd] of hunks) {
    const slice = ops.slice(hStart, hEnd + 1);
    let oldCount = 0;
    let newCount = 0;
    let firstOld = null;
    let firstNew = null;

    for (const op of slice) {
      if (op.type === "equal") {
        if (firstOld === null) firstOld = op.oldLine;
        if (firstNew === null) firstNew = op.newLine;
        oldCount += 1;
        newCount += 1;
      } else if (op.type === "del") {
        if (firstOld === null) firstOld = op.oldLine;
        oldCount += 1;
      } else {
        if (firstNew === null) firstNew = op.newLine;
        newCount += 1;
      }
    }

    const oldStart = oldCount === 0 ? Math.max(0, (firstNew ?? 1) - 1) : firstOld;
    const newStart = newCount === 0 ? Math.max(0, (firstOld ?? 1) - 1) : firstNew;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);

    for (const op of slice) {
      if (op.type === "equal") out.push(` ${op.line}`);
      else if (op.type === "del") out.push(`-${op.line}`);
      else out.push(`+${op.line}`);
    }
  }

  return {
    unifiedDiff: out.join("\n"),
    additions,
    deletions,
    changedLines
  };
}

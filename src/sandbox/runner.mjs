import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * Extract readable error diagnostic from a TAP YAML block (2-space indented).
 */
function extractYamlDiagnostic(yamlLines) {
  if (!yamlLines.length) return "";
  const lines = yamlLines.map((line) => line.replace(/^ {2}/, ""));
  const extracted = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.startsWith("error:")) {
      const rest = line.slice("error:".length).trim();
      if (rest === "|-" || rest === "|") {
        const block = [];
        for (let j = i + 1; j < lines.length; j += 1) {
          if (/^ {2}/.test(lines[j]) || lines[j] === "") {
            block.push(lines[j].replace(/^ {2}/, ""));
            i = j;
          } else {
            break;
          }
        }
        const cleaned = block.join("\n").trim();
        if (cleaned) extracted.push(cleaned);
      } else if (rest) {
        extracted.push(rest.replace(/^['"]|['"]$/g, ""));
      }
    } else if (line.startsWith("expected:") || line.startsWith("actual:")) {
      extracted.push(line.trim());
    }
  }

  if (extracted.length > 0) {
    return extracted.join("\n").trim();
  }
  return lines
    .filter((l) => l !== "---" && l !== "..." && !l.startsWith("duration_ms:") && !l.startsWith("type:"))
    .slice(0, 8)
    .join("\n")
    .trim();
}

/**
 * Parse Node.js TAP output without subtest/top-level double counting.
 */
export function parseTapOutput(rawOutput = "", exitCode = 0, timedOut = false) {
  const lines = String(rawOutput).replace(/\r\n/g, "\n").split("\n");
  const cases = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const match = line.match(/^(ok|not ok)\s+\d+\s*(?:-\s*)?(.*)$/);
    if (!match) continue; // Only 0-indentation top-level TAP test lines

    const ok = match[1] === "ok";
    const name = (match[2] || "unnamed test").trim();
    let diagnostic = "";

    if (i + 1 < lines.length && lines[i + 1] === "  ---") {
      const yamlLines = [];
      i += 2;
      while (i < lines.length && lines[i] !== "  ...") {
        yamlLines.push(lines[i]);
        i += 1;
      }
      if (!ok) {
        diagnostic = extractYamlDiagnostic(yamlLines);
      }
    }

    cases.push({ name, ok, diagnostic });
  }

  // Fallback to TAP summary comments if no top-level test lines were emitted
  let summaryTests = null;
  let summaryPass = null;
  let summaryFail = null;
  for (const line of lines) {
    const t = line.match(/^# tests\s+(\d+)/);
    if (t) summaryTests = Number(t[1]);
    const p = line.match(/^# pass\s+(\d+)/);
    if (p) summaryPass = Number(p[1]);
    const f = line.match(/^# fail\s+(\d+)/);
    if (f) summaryFail = Number(f[1]);
  }

  let passedCount = cases.filter((c) => c.ok).length;
  let failedCount = cases.filter((c) => !c.ok).length;
  let totalCount = cases.length;

  if (totalCount === 0 && summaryTests !== null && summaryTests > 0) {
    totalCount = summaryTests;
    passedCount = summaryPass ?? 0;
    failedCount = summaryFail ?? Math.max(0, totalCount - passedCount);
  }

  if (totalCount === 0 && (timedOut || exitCode !== 0)) {
    totalCount = 1;
    failedCount = 1;
    passedCount = 0;
    const fallbackDiag = timedOut
      ? "Sandbox execution timed out"
      : String(rawOutput).trim().slice(0, 800) || `Process exited with code ${exitCode}`;
    cases.push({
      name: timedOut ? "sandbox-timeout" : "sandbox-execution",
      ok: false,
      diagnostic: fallbackDiag
    });
  }

  if (timedOut && cases.every((c) => c.ok)) {
    failedCount += 1;
    totalCount += 1;
    cases.push({
      name: "sandbox-timeout",
      ok: false,
      diagnostic: "Sandbox execution timed out"
    });
  }

  const passed = !timedOut && exitCode === 0 && failedCount === 0 && totalCount > 0;

  return {
    passed,
    passedCount,
    failedCount,
    totalCount,
    cases
  };
}

/**
 * Execute target ESM code and node:test suite in an isolated ephemeral workspace.
 */
export async function executeInSandbox({
  code = "",
  testCode = "",
  timeoutMs = 2500,
  tmpRoot = os.tmpdir()
} = {}) {
  const effectiveTimeout = Math.max(100, Number(timeoutMs) || 2500);
  const tmpDir = await fs.mkdtemp(path.join(tmpRoot, "flashpoint-sbx-"));
  const startedAt = performance.now();

  try {
    await Promise.all([
      fs.writeFile(path.join(tmpDir, "package.json"), JSON.stringify({ type: "module" }), "utf8"),
      fs.writeFile(path.join(tmpDir, "target.mjs"), String(code), "utf8"),
      fs.writeFile(path.join(tmpDir, "suite.test.mjs"), String(testCode), "utf8")
    ]);

    const result = await new Promise((resolve) => {
      let stdout = "";
      let stderr = "";
      let timedOut = false;
      let settled = false;

      const child = spawn(
        process.execPath,
        ["--test", "--test-reporter=tap", "suite.test.mjs"],
        {
          cwd: tmpDir,
          env: {
            PATH: process.env.PATH || "",
            NODE_NO_WARNINGS: "1"
          },
          stdio: ["ignore", "pipe", "pipe"]
        }
      );

      const timer = setTimeout(() => {
        timedOut = true;
        try {
          child.kill("SIGKILL");
        } catch {
          // Ignore kill errors if process already exited
        }
      }, effectiveTimeout);

      child.stdout.on("data", (chunk) => {
        stdout += chunk.toString("utf8");
      });

      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString("utf8");
      });

      const finish = (exitCode) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({
          stdout,
          stderr,
          timedOut,
          exitCode: typeof exitCode === "number" ? exitCode : 1
        });
      };

      child.on("error", (err) => {
        stderr += `\n${err.message}`;
        finish(1);
      });

      child.on("close", (code) => {
        finish(code);
      });
    });

    const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
    const rawOutput = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    const parsed = parseTapOutput(rawOutput, result.exitCode, result.timedOut);

    return {
      passed: parsed.passed,
      passedCount: parsed.passedCount,
      failedCount: parsed.failedCount,
      totalCount: parsed.totalCount,
      timedOut: result.timedOut,
      durationMs,
      cases: parsed.cases,
      rawOutput,
      exitCode: result.exitCode
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

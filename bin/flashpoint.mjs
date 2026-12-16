#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { MODELS } from "../src/contracts.mjs";
import {
  createVerificationAttestation,
  verifyVerificationAttestation
} from "../src/nexus/attestation.mjs";
import { generateIncidentPostmortem } from "../src/nexus/postmortem.mjs";

const VALID_MODES = new Set(["open-weight", "nexus-auto"]);
const VALID_TIERS = new Set(["ultrafast", "spot"]);
const VALID_HARNESSES = new Set(["claude", "codex", "opencode", "mcp", "all"]);
const LORA_ID_REGEX = /^accounts\/[a-zA-Z0-9_-]+\/models\/[a-zA-Z0-9._-]+$/;

function printHelp() {
  const helpText = `Flashpoint — Sub-2-Second 2-Round CEGIS Incident Patch Racer & Fireworks Nexus CLI

Usage:
  flashpoint <command> [options]

Commands:
  help, --help, -h
      Show this usage guide.

  list [--json]
      List the 5 production incident scenarios (id, title, domain, severity).

  race [scenarioId] [--mode open-weight|nexus-auto] [--tier ultrafast|spot] [--lora <accounts/.../models/...>] [--replay] [--report <filePath.md>] [--json]
      Run a full 2-round CEGIS speculative race + isolated Node TAP verification.
      Defaults to "webhook-idempotency" if scenarioId is omitted.

  fix <targetFile> <testFile> [--mode open-weight|nexus-auto] [--tier ultrafast|spot] [--lora <accounts/.../models/...>] [--replay] [--write] [--report <filePath.md>]
      Verify and repair a local ESM module against a node:test suite using CEGIS.
      Pass --write to apply the verified winning patch back to <targetFile>.

  mutate <targetFile> [--write]
      Inject a deterministic single-line semantic fault for live demo/testing.
      Pass --write to overwrite <targetFile> with the mutated source.

  ci [scenarioId | <targetFile> <testFile>] [--mode open-weight|nexus-auto] [--tier ultrafast|spot] [--lora <accounts/.../models/...>] [--replay] [--attest <filePath>] [--report <filePath.md>] [--json]
      Run the 2-round CEGIS verification gate on a scenario or local module + test suite.
      Exits 0 only if the winning candidate passes 100% of TAP tests; optionally writes a SHA-256 attestation receipt and Markdown postmortem.

  verify-receipt <receiptFile> [--target <targetFile>] [--tests <testFile>] [--patch <patchedFile>] [--json]
      Cryptographically recompute and validate a SHA-256 verification attestation receipt (and optional source files).
      Exits 0 only if the receipt bundle digest and all provided artifact hashes match and verified === true.

  mcp
      Start the native Model Context Protocol (MCP) JSON-RPC 2.0 server over stdio.

  nexus-config [--harness claude|codex|opencode|mcp|all] [--mode open-weight|nexus-auto] [--tier ultrafast|spot] [--lora <accounts/.../models/...>] [--json]
      Print ready-to-run Fireworks Nexus CLI commands, MCP setup, and coding-agent configs.

Options:
  --mode <open-weight|nexus-auto>   Routing track (default: open-weight)
  --tier <ultrafast|spot>           Serving tier: ultrafast or 50%-off spot CI (default: ultrafast)
  --lora <accounts/.../models/...>  Optional Serverless LoRA or Cyber Access adapter on Lane A
  --replay                          Force recorded benchmark replay pacing (still runs real TAP tests)
  --write                           Write winning patch or mutation to target file
  --attest <filePath>               Write SHA-256 verification attestation JSON receipt (for ci)
  --report <filePath.md>            Write Markdown incident postmortem report (for race, fix, ci)
  --target <filePath>               Verify buggy target source against receipt digest (for verify-receipt)
  --tests <filePath>                Verify baseline test suite against receipt digest (for verify-receipt)
  --patch <filePath>                Verify patched module against receipt digest (for verify-receipt)
  --harness <name>                  Filter nexus-config output (claude|codex|opencode|mcp|all)
  --json                            Emit machine-readable JSON output

Environment:
  FIREWORKS_API_KEY                 Enables live Fireworks Ultra-fast & Nexus Auto inference
  FIREWORKS_LORA_ADAPTER            Default Serverless LoRA adapter ID (accounts/.../models/...)
  ANTHROPIC_API_KEY                 Optional upstream key forwarded only on model="auto"
  OPENAI_API_KEY                    Optional upstream key forwarded only on model="auto"
  FLASHPOINT_GATEWAY_URL            Gateway origin for nexus-config (default: http://localhost:4310)
`;
  process.stdout.write(helpText);
}

function parseCliArgs(argv) {
  const positionals = [];
  const flags = {
    mode: "open-weight",
    tier: "ultrafast",
    lora: String(process.env.FIREWORKS_LORA_ADAPTER || "").trim(),
    harness: "all",
    attest: "",
    report: "",
    target: "",
    tests: "",
    patch: "",
    replay: false,
    write: false,
    json: false,
    help: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      flags.help = true;
    } else if (arg === "--replay") {
      flags.replay = true;
    } else if (arg === "--write") {
      flags.write = true;
    } else if (arg === "--json") {
      flags.json = true;
    } else if (arg === "--attest") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("Missing value for --attest <filePath>");
      }
      flags.attest = next;
      i += 1;
    } else if (arg.startsWith("--attest=")) {
      const val = arg.slice("--attest=".length);
      if (!val) {
        throw new Error("Missing value for --attest=<filePath>");
      }
      flags.attest = val;
    } else if (arg === "--report") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("Missing value for --report <filePath.md>");
      }
      flags.report = next;
      i += 1;
    } else if (arg.startsWith("--report=")) {
      const val = arg.slice("--report=".length);
      if (!val) {
        throw new Error("Missing value for --report=<filePath.md>");
      }
      flags.report = val;
    } else if (arg === "--target") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("Missing value for --target <filePath>");
      }
      flags.target = next;
      i += 1;
    } else if (arg.startsWith("--target=")) {
      flags.target = arg.slice("--target=".length);
    } else if (arg === "--tests") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("Missing value for --tests <filePath>");
      }
      flags.tests = next;
      i += 1;
    } else if (arg.startsWith("--tests=")) {
      flags.tests = arg.slice("--tests=".length);
    } else if (arg === "--patch") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("Missing value for --patch <filePath>");
      }
      flags.patch = next;
      i += 1;
    } else if (arg.startsWith("--patch=")) {
      flags.patch = arg.slice("--patch=".length);
    } else if (arg === "--mode") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("Missing value for --mode (expected open-weight or nexus-auto)");
      }
      flags.mode = next;
      i += 1;
    } else if (arg.startsWith("--mode=")) {
      flags.mode = arg.slice("--mode=".length);
    } else if (arg === "--tier") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("Missing value for --tier (expected ultrafast or spot)");
      }
      flags.tier = next;
      i += 1;
    } else if (arg.startsWith("--tier=")) {
      flags.tier = arg.slice("--tier=".length);
    } else if (arg === "--lora") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("Missing value for --lora <accounts/.../models/...>");
      }
      flags.lora = next.trim();
      i += 1;
    } else if (arg.startsWith("--lora=")) {
      const val = arg.slice("--lora=".length).trim();
      if (!val) {
        throw new Error("Missing value for --lora=<accounts/.../models/...>");
      }
      flags.lora = val;
    } else if (arg === "--harness") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("Missing value for --harness (expected claude, codex, opencode, mcp, or all)");
      }
      flags.harness = next;
      i += 1;
    } else if (arg.startsWith("--harness=")) {
      flags.harness = arg.slice("--harness=".length);
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      positionals.push(arg);
    }
  }

  if (!VALID_MODES.has(flags.mode)) {
    throw new Error(`Invalid --mode "${flags.mode}". Expected "open-weight" or "nexus-auto".`);
  }
  if (!VALID_TIERS.has(flags.tier)) {
    throw new Error(`Invalid --tier "${flags.tier}". Expected "ultrafast" or "spot".`);
  }
  if (flags.lora && !LORA_ID_REGEX.test(flags.lora)) {
    throw new Error(`Invalid --lora "${flags.lora}". Expected "accounts/<org>/models/<adapter>".`);
  }
  if (!VALID_HARNESSES.has(flags.harness)) {
    throw new Error(`Invalid --harness "${flags.harness}". Expected claude, codex, opencode, mcp, or all.`);
  }

  return { positionals, flags };
}

function padRight(value, width) {
  const str = String(value ?? "");
  return str.length >= width ? str.slice(0, width - 1) + " " : str + " ".repeat(width - str.length);
}

function padLeft(value, width) {
  const str = String(value ?? "");
  return str.length >= width ? str : " ".repeat(width - str.length) + str;
}

function formatTestScore(result) {
  if (!result) return "0/0";
  const passed = result.passedCount ?? 0;
  const total = result.totalCount ?? 0;
  return `${passed}/${total}`;
}

function formatTable(headers, rows) {
  const widths = headers.map((h, colIdx) => {
    const cellMax = rows.reduce((max, row) => Math.max(max, String(row[colIdx] ?? "").length), 0);
    return Math.max(h.length, cellMax) + 2;
  });

  const headerLine = headers.map((h, i) => padRight(h, widths[i])).join("");
  const sepLine = widths.map((w) => "-".repeat(w - 1) + " ").join("");
  const bodyLines = rows.map((row) => row.map((cell, i) => padRight(cell, widths[i])).join(""));
  return [headerLine, sepLine, ...bodyLines].join("\n");
}

function resolveCredentials(loraModel = "") {
  return {
    apiKey: process.env.FIREWORKS_API_KEY || "",
    anthropicApiKey: process.env.ANTHROPIC_API_KEY || "",
    openaiApiKey: process.env.OPENAI_API_KEY || "",
    loraModel: loraModel || process.env.FIREWORKS_LORA_ADAPTER || ""
  };
}

function getDiffText(candidate) {
  if (!candidate) return "";
  if (typeof candidate.unifiedDiff === "string" && candidate.unifiedDiff.trim()) {
    return candidate.unifiedDiff;
  }
  if (candidate.diff && typeof candidate.diff.unifiedDiff === "string") {
    return candidate.diff.unifiedDiff;
  }
  return "";
}

function renderRaceReport({ title, routeInfo, baselineInfo, result }) {
  const summary = result.summaryMetrics || {};
  const winner = result.winner || {};
  const lanes = Array.isArray(result.lanes) ? result.lanes : [];
  const repair = result.cegisRepair || null;
  const executionMode =
    result?.executionMode || routeInfo?.executionMode || (process.env.FIREWORKS_API_KEY ? "live" : "replay");
  const modeLabel =
    executionMode === "live"
      ? "Live Fireworks API"
      : executionMode === "replay-fallback"
        ? "Replay fallback (live API error)"
        : "Recorded benchmark replay";
  const servingTier = result?.servingTier || routeInfo?.nexusDecision?.servingTier || routeInfo?.servingTier || "ultrafast";
  const tierLabel = servingTier === "spot" ? "spot (50% off)" : "ultrafast";
  const loraAdapter = result?.loraAdapter || result?.loraModel || routeInfo?.nexusDecision?.loraAdapter || "";
  const securityAdvisory = routeInfo?.nexusDecision?.securityAdvisory || "";

  const lines = [];
  lines.push(`=== Flashpoint 2-Round CEGIS Race: ${title} ===`);
  lines.push(
    `Track: ${routeInfo?.routingMode || "open-weight"} | Tier: ${tierLabel} | Execution: ${modeLabel}` +
      (loraAdapter ? ` | LoRA: ${loraAdapter}` : "") +
      (routeInfo?.complexity ? ` | AST Complexity: ${routeInfo.complexity.score}/100` : "")
  );
  if (Array.isArray(result?.fallbackReasons) && result.fallbackReasons.length > 0) {
    lines.push(`Fallback Reason: ${result.fallbackReasons[0]}`);
  }
  if (securityAdvisory) {
    lines.push(`Security Advisory: ${securityAdvisory}`);
  }

  if (baselineInfo) {
    lines.push(
      `Baseline TAP: ${baselineInfo.passedCount ?? 0}/${baselineInfo.totalCount ?? 0} passed (${baselineInfo.durationMs ?? 0} ms) -> ${baselineInfo.passed ? "PASS" : "FAIL reproduced"}`
    );
  }

  lines.push("");
  const tableRows = lanes.map((lane) => {
    const modelLabel = MODELS[lane.modelId]?.label || lane.modelId || "-";
    const baseScore = `${formatTestScore(lane.baselineResult)} ${lane.passedBaseline ? "PASS" : "FAIL"}`;
    const advScore = lane.adversarialResult
      ? `${formatTestScore(lane.adversarialResult)} ${lane.passedAdversarial ? "PASS" : "FAIL"}`
      : "-";
    let repairStatus = "n/a";
    if (repair && (repair.lane === lane.strategy || lane.strategy === "surgical")) {
      repairStatus = `${repair.beforeScore || baseScore} -> ${repair.afterScore || `${repair.totalTestsPassed}/${repair.totalTestsRun}`} (${repair.passedAll ? "FIXED" : "FAIL"})`;
    } else if (lane.passedAll) {
      repairStatus = "R1 clean";
    }
    return [
      lane.strategy || "-",
      modelLabel,
      `${Math.round(lane.tokPerSec || 0)} tok/s`,
      `${Math.round(lane.ttftMs || 0)} ms`,
      baseScore,
      advScore,
      repairStatus
    ];
  });

  if (repair) {
    const repairModel = MODELS[repair.modelId]?.label || repair.modelId || "deepseek-v4p1-flash-1017-ultrafast";
    tableRows.push([
      "cegis_repair (R2)",
      repairModel,
      `${Math.round(repair.tokPerSec || 0)} tok/s`,
      `${Math.round(repair.ttftMs || 0)} ms`,
      formatTestScore(repair.baselineResult) + (repair.passedBaseline ? " PASS" : " FAIL"),
      formatTestScore(repair.adversarialResult) + (repair.passedAdversarial ? " PASS" : " FAIL"),
      repair.passedAll ? "VERIFIED" : "FAILED"
    ]);
  }

  lines.push(
    formatTable(
      ["Lane", "Model", "Throughput", "TTFT", "Baseline TAP", "Adversarial TAP", "CEGIS R2"],
      tableRows
    )
  );

  if (repair) {
    lines.push("");
    lines.push(
      `CEGIS Round-2 Counterexample Caught: ${repair.counterexampleCaught || "adversarial edge case"} (${repair.beforeScore || "caught"} -> ${repair.afterScore || "green"})`
    );
  }

  lines.push("");
  const speedup = summary.speedupFactor ? `${summary.speedupFactor}x` : "n/a";
  const costSaved = summary.costSavedPct != null ? `${summary.costSavedPct}%` : "n/a";
  lines.push(
    `Wall: ${summary.wallMs ?? 0} ms vs Legacy 45 tok/s: ${summary.legacyWallMs ?? 0} ms (${speedup} speedup)`
  );
  lines.push(
    `Peak Speed: ${Math.round(summary.peakTokPerSec || 0)} tok/s | Cost: $${summary.totalCostUsd ?? 0} vs $${summary.frontierCostUsd ?? 0} (${costSaved} saved)`
  );

  const winnerStrategy = winner.strategy || winner.lane || "unknown";
  const winnerModel = MODELS[winner.modelId]?.label || winner.modelId || "unknown";
  lines.push(
    `Winner: ${winnerStrategy} (${winnerModel}) — ${winner.totalTestsPassed ?? 0}/${winner.totalTestsRun ?? 0} TAP tests passed`
  );

  const diffText = getDiffText(winner) || getDiffText(repair);
  if (diffText) {
    lines.push("");
    lines.push("--- Winning Unified Diff ---");
    lines.push(diffText.trimEnd());
  }

  return lines.join("\n") + "\n";
}

async function handleList(flags) {
  const { listScenarios } = await import("../src/scenarios/index.mjs");
  const scenarios = listScenarios();

  if (flags.json) {
    process.stdout.write(JSON.stringify({ scenarios }, null, 2) + "\n");
    return;
  }

  const rows = scenarios.map((s) => [s.id, s.title, s.domain, s.severity || "-"]);
  process.stdout.write(formatTable(["ID", "Title", "Domain", "Severity"], rows) + "\n");
}

async function runRaceWithCollector({
  scenario = null,
  buggyCode,
  baselineTests,
  stackTrace = "",
  routingMode,
  servingTier = "ultrafast",
  loraModel = "",
  executionMode
}) {
  const [{ runSpeculativeRace }, verifier] = await Promise.all([
    import("../src/nexus/racer.mjs"),
    import("../src/sandbox/verifier.mjs")
  ]);

  let routeInfo = null;
  let baselineInfo = null;
  let completePayload = null;

  const returnValue = await runSpeculativeRace({
    scenario,
    buggyCode,
    baselineTests,
    stackTrace,
    routingMode,
    servingTier,
    loraModel,
    executionMode,
    credentials: resolveCredentials(loraModel),
    verifier,
    onEvent(eventName, data) {
      if (eventName === "route") {
        routeInfo = data;
      } else if (eventName === "baseline") {
        baselineInfo = data;
      } else if (eventName === "complete") {
        completePayload = data;
      }
    }
  });

  const result = completePayload || returnValue;
  return { routeInfo, baselineInfo, result };
}

async function writePostmortemReportIfRequested(reportPath, result, title) {
  if (!reportPath) return;
  const absReport = path.resolve(process.cwd(), reportPath);
  await fs.mkdir(path.dirname(absReport), { recursive: true });
  const markdown =
    result?.postmortemMarkdown && (!title || title === result?.scenarioId)
      ? result.postmortemMarkdown
      : generateIncidentPostmortem(result || {}, { title });
  await fs.writeFile(absReport, markdown, "utf8");
}

async function handleRace(positionals, flags) {
  const scenarioId = positionals[1] || "webhook-idempotency";
  const { getScenarioById, listScenarios } = await import("../src/scenarios/index.mjs");
  const scenario = getScenarioById(scenarioId);

  if (!scenario) {
    const available = listScenarios()
      .map((s) => s.id)
      .join(", ");
    throw new Error(`Unknown scenario "${scenarioId}". Available scenarios: ${available}`);
  }

  const executionMode = flags.replay ? "replay" : "auto";
  const { routeInfo, baselineInfo, result } = await runRaceWithCollector({
    scenario,
    buggyCode: scenario.buggyCode,
    baselineTests: scenario.baselineTests,
    stackTrace: scenario.stackTrace || "",
    routingMode: flags.mode,
    servingTier: flags.tier,
    loraModel: flags.lora,
    executionMode
  });

  await writePostmortemReportIfRequested(
    flags.report,
    result,
    `${scenario.title} (${scenario.id})`
  );

  if (flags.json) {
    process.stdout.write(
      JSON.stringify(
        {
          scenarioId: scenario.id,
          title: scenario.title,
          servingTier: result?.servingTier || routeInfo?.nexusDecision?.servingTier || flags.tier,
          loraModel: result?.loraModel || routeInfo?.nexusDecision?.loraAdapter || flags.lora || null,
          route: routeInfo,
          baseline: baselineInfo,
          ...result
        },
        null,
        2
      ) + "\n"
    );
    return;
  }

  process.stdout.write(
    renderRaceReport({
      title: `${scenario.title} (${scenario.id})`,
      routeInfo,
      baselineInfo,
      result
    })
  );

  if (!result?.winner?.passedAll) {
    process.exitCode = 1;
  }
}

function normalizeLocalTests(absTarget, rawTestCode) {
  const targetBase = path.basename(absTarget).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return rawTestCode.replace(
    new RegExp(`(["'])([^"']*${targetBase})\\1`, "g"),
    '"./target.mjs"'
  );
}

async function handleFix(positionals, flags) {
  const targetFile = positionals[1];
  const testFile = positionals[2];
  if (!targetFile || !testFile) {
    throw new Error(
      "Usage: flashpoint fix <targetFile> <testFile> [--mode open-weight|nexus-auto] [--tier ultrafast|spot] [--lora <accounts/.../models/...>] [--replay] [--write]"
    );
  }

  const absTarget = path.resolve(process.cwd(), targetFile);
  const absTest = path.resolve(process.cwd(), testFile);
  const [buggyCode, rawTestCode] = await Promise.all([
    fs.readFile(absTarget, "utf8"),
    fs.readFile(absTest, "utf8")
  ]);

  const normalizedTests = normalizeLocalTests(absTarget, rawTestCode);

  const executionMode = flags.replay ? "replay" : "auto";

  const { routeInfo, baselineInfo, result } = await runRaceWithCollector({
    scenario: null,
    buggyCode,
    baselineTests: normalizedTests,
    stackTrace: "",
    routingMode: flags.mode,
    servingTier: flags.tier,
    loraModel: flags.lora,
    executionMode
  });

  await writePostmortemReportIfRequested(
    flags.report,
    result,
    `${targetFile} (vs ${testFile})`
  );

  if (flags.json) {
    process.stdout.write(
      JSON.stringify(
        {
          targetFile,
          testFile,
          servingTier: result?.servingTier || routeInfo?.nexusDecision?.servingTier || flags.tier,
          loraModel: result?.loraModel || routeInfo?.nexusDecision?.loraAdapter || flags.lora || null,
          route: routeInfo,
          baseline: baselineInfo,
          ...result
        },
        null,
        2
      ) + "\n"
    );
  } else {
    process.stdout.write(
      renderRaceReport({
        title: `${targetFile} (vs ${testFile})`,
        routeInfo,
        baselineInfo,
        result
      })
    );
  }

  const winner = result?.winner;
  const patchedCode = winner?.repairedCode || winner?.patchedCode;
  if (flags.write) {
    if (!winner?.passedAll || !patchedCode) {
      throw new Error("Refusing to write patch because no candidate passed 100% of TAP verification tests.");
    }
    await fs.writeFile(absTarget, patchedCode, "utf8");
    process.stdout.write(`Wrote verified patch to ${targetFile}\n`);
  }

  if (!winner?.passedAll) {
    process.exitCode = 1;
  }
}

async function handleMutate(positionals, flags) {
  const targetFile = positionals[1];
  if (!targetFile) {
    throw new Error("Usage: flashpoint mutate <targetFile> [--write]");
  }

  const absTarget = path.resolve(process.cwd(), targetFile);
  const sourceCode = await fs.readFile(absTarget, "utf8");
  const { mutateCode } = await import("../src/sandbox/mutator.mjs");
  const mutation = mutateCode(sourceCode);

  if (flags.json) {
    process.stdout.write(JSON.stringify({ targetFile, ...mutation }, null, 2) + "\n");
  } else if (!mutation.mutated) {
    process.stdout.write(`No deterministic single-line fault pattern matched in ${targetFile}.\n`);
  } else {
    process.stdout.write(
      `Injected fault in ${targetFile} at line ${mutation.lineNumber}: ${mutation.description}\n\n`
    );
    if (mutation.diff?.unifiedDiff) {
      process.stdout.write(mutation.diff.unifiedDiff.trimEnd() + "\n");
    }
  }

  if (flags.write && mutation.mutated) {
    await fs.writeFile(absTarget, mutation.mutatedCode, "utf8");
    if (!flags.json) {
      process.stdout.write(`\nWrote mutated source to ${targetFile}\n`);
    }
  }
}

async function handleCi(positionals, flags) {
  if (positionals.length > 3) {
    throw new Error(
      "Usage: flashpoint ci [scenarioId | <targetFile> <testFile>] [--mode open-weight|nexus-auto] [--replay] [--attest <filePath>] [--json]"
    );
  }

  const executionMode = flags.replay ? "replay" : "auto";
  let scenario = null;
  let scenarioId = "custom";
  let targetLabel = "";
  let buggyCode = "";
  let baselineTests = "";
  let stackTrace = "";

  if (positionals.length <= 2) {
    scenarioId = positionals[1] || "webhook-idempotency";
    const { getScenarioById, listScenarios } = await import("../src/scenarios/index.mjs");
    scenario = getScenarioById(scenarioId);
    if (!scenario) {
      const available = listScenarios()
        .map((s) => s.id)
        .join(", ");
      throw new Error(
        `Unknown scenario "${scenarioId}". Available scenarios: ${available} (or pass <targetFile> <testFile> to verify local files).`
      );
    }
    targetLabel = `${scenario.title} (${scenario.id})`;
    buggyCode = scenario.buggyCode;
    baselineTests = scenario.baselineTests;
    stackTrace = scenario.stackTrace || "";
  } else {
    const targetFile = positionals[1];
    const testFile = positionals[2];
    const absTarget = path.resolve(process.cwd(), targetFile);
    const absTest = path.resolve(process.cwd(), testFile);
    const [rawCode, rawTestCode] = await Promise.all([
      fs.readFile(absTarget, "utf8"),
      fs.readFile(absTest, "utf8")
    ]);
    targetLabel = `${targetFile} (vs ${testFile})`;
    buggyCode = rawCode;
    baselineTests = normalizeLocalTests(absTarget, rawTestCode);
  }

  const { routeInfo, baselineInfo, result } = await runRaceWithCollector({
    scenario,
    buggyCode,
    baselineTests,
    stackTrace,
    routingMode: flags.mode,
    servingTier: flags.tier,
    loraModel: flags.lora,
    executionMode
  });

  const resolvedExecutionMode =
    result?.executionMode ||
    routeInfo?.executionMode ||
    (executionMode === "replay" ? "replay" : process.env.FIREWORKS_API_KEY ? "live" : "replay");
  const resolvedTier = result?.servingTier || routeInfo?.nexusDecision?.servingTier || routeInfo?.servingTier || flags.tier;
  const resolvedLora = result?.loraAdapter || result?.loraModel || routeInfo?.nexusDecision?.loraAdapter || flags.lora || "";
  const securityAdvisory = routeInfo?.nexusDecision?.securityAdvisory || "";

  const hasMatchingAttestation =
    Boolean(result?.attestation?.digests?.bundleSha256) &&
    result.attestation.servingTier === resolvedTier &&
    (result.attestation.loraAdapter ?? null) === (resolvedLora || null);

  const attestation = hasMatchingAttestation
    ? result.attestation
    : createVerificationAttestation({
        scenarioId,
        routingMode: routeInfo?.routingMode || flags.mode,
        executionMode: resolvedExecutionMode,
        servingTier: resolvedTier,
        loraAdapter: resolvedLora || null,
        buggyCode,
        baselineTests,
        winner: result?.winner || null,
        cegisRoundsUsed: result?.cegisRoundsUsed ?? 1,
        counterexamplesCaught: result?.counterexamplesCaught ?? 0,
        summaryMetrics: result?.summaryMetrics || {}
      });

  if (flags.attest) {
    const absAttest = path.resolve(process.cwd(), flags.attest);
    await fs.mkdir(path.dirname(absAttest), { recursive: true });
    await fs.writeFile(absAttest, JSON.stringify(attestation, null, 2) + "\n", "utf8");
  }

  await writePostmortemReportIfRequested(
    flags.report,
    { ...result, attestation },
    targetLabel
  );

  const winner = result?.winner || null;
  const passedAll = winner?.passedAll === true;

  if (flags.json) {
    process.stdout.write(
      JSON.stringify(
        {
          target: targetLabel,
          scenarioId,
          servingTier: resolvedTier,
          loraModel: resolvedLora || null,
          route: routeInfo,
          baseline: baselineInfo,
          ...result,
          attestation,
          ...(flags.attest ? { attestationPath: flags.attest } : {}),
          ...(flags.report ? { reportPath: flags.report } : {})
        },
        null,
        2
      ) + "\n"
    );
  } else {
    const winnerModel = MODELS[winner?.modelId]?.label || winner?.modelId || "none";
    const winnerStrategy = winner?.strategy || winner?.lane || "none";
    const rounds = result?.cegisRoundsUsed ?? 1;
    const caught = result?.counterexamplesCaught ?? 0;
    const tapPassed = winner?.totalTestsPassed ?? 0;
    const tapTotal = winner?.totalTestsRun ?? 0;
    const wallMs = result?.summaryMetrics?.wallMs ?? 0;
    const bundleSha256 = attestation?.digests?.bundleSha256 || "";

    const lines = [
      `=== Flashpoint CI Verification: ${passedAll ? "PASS" : "FAIL"} ===`,
      `Target:       ${targetLabel}`,
      `Track:        ${routeInfo?.routingMode || flags.mode} (${resolvedExecutionMode})`,
      `Tier:         ${resolvedTier === "spot" ? "spot (50% off)" : "ultrafast"}`,
      ...(resolvedLora ? [`LoRA:         ${resolvedLora}`] : []),
      ...(securityAdvisory ? [`Advisory:     ${securityAdvisory}`] : []),
      `Winner:       ${winnerStrategy} (${winnerModel})`,
      `CEGIS Rounds: ${rounds} (counterexamples caught: ${caught})`,
      `TAP Score:    ${tapPassed}/${tapTotal} passed (${wallMs} ms)`,
      `SHA-256:      ${bundleSha256}`
    ];
    if (flags.attest) {
      lines.push(`Attestation:  ${flags.attest}`);
    }
    if (flags.report) {
      lines.push(`Postmortem:   ${flags.report}`);
    }
    if (Array.isArray(result?.fallbackReasons) && result.fallbackReasons.length > 0) {
      lines.push(`Fallback:     ${result.fallbackReasons[0]}`);
    }
    process.stdout.write(lines.join("\n") + "\n");
  }

  process.exitCode = passedAll ? 0 : 1;
}

async function handleVerifyReceipt(positionals, flags) {
  const receiptFile = positionals[1];
  if (!receiptFile) {
    throw new Error(
      "Usage: flashpoint verify-receipt <receiptFile> [--target <targetFile>] [--tests <testFile>] [--patch <patchedFile>] [--json]"
    );
  }

  const absReceipt = path.resolve(process.cwd(), receiptFile);
  const rawReceipt = await fs.readFile(absReceipt, "utf8");
  let receipt;
  try {
    receipt = JSON.parse(rawReceipt);
  } catch {
    throw new Error(`Invalid JSON in attestation receipt: ${receiptFile}`);
  }

  const inputs = {};
  let absTarget = "";
  if (flags.target) {
    absTarget = path.resolve(process.cwd(), flags.target);
    inputs.buggyCode = await fs.readFile(absTarget, "utf8");
  }
  if (flags.tests) {
    const absTests = path.resolve(process.cwd(), flags.tests);
    const rawTests = await fs.readFile(absTests, "utf8");
    inputs.baselineTests = rawTests;
    if (absTarget) {
      inputs.baselineTestsCandidates = [rawTests, normalizeLocalTests(absTarget, rawTests)];
    }
  }
  if (flags.patch) {
    const absPatch = path.resolve(process.cwd(), flags.patch);
    inputs.patchedCode = await fs.readFile(absPatch, "utf8");
  }

  const verification = verifyVerificationAttestation(receipt, inputs);

  if (flags.json) {
    process.stdout.write(
      JSON.stringify({ receiptFile, ...verification }, null, 2) + "\n"
    );
  } else {
    const statusLabel =
      verification.valid && verification.verifiedPass
        ? "VALID & VERIFIED"
        : verification.valid
          ? "VALID HASH (UNVERIFIED PATCH)"
          : "INVALID / TAMPERED";
    const lines = [
      `=== Flashpoint Attestation Receipt Verification: ${statusLabel} ===`,
      `Receipt:      ${receiptFile}`,
      `Attestation:  ${verification.attestationId || "none"}`,
      `Scenario:     ${verification.scenarioId || "none"}`,
      `Expected SHA: ${verification.expectedBundleSha256 || "n/a"}`,
      `Receipt SHA:  ${verification.actualBundleSha256 || "n/a"}`
    ];
    if (verification.checks.buggyCodeHashMatches !== null) {
      lines.push(`Target Hash:  ${verification.checks.buggyCodeHashMatches ? "MATCH" : "MISMATCH"}`);
    }
    if (verification.checks.baselineTestsHashMatches !== null) {
      lines.push(`Tests Hash:   ${verification.checks.baselineTestsHashMatches ? "MATCH" : "MISMATCH"}`);
    }
    if (verification.checks.verifiedPatchHashMatches !== null) {
      lines.push(`Patch Hash:   ${verification.checks.verifiedPatchHashMatches ? "MATCH" : "MISMATCH"}`);
    }
    if (verification.errors.length > 0) {
      lines.push(`Errors:       ${verification.errors.join("; ")}`);
    }
    process.stdout.write(lines.join("\n") + "\n");
  }

  process.exitCode = verification.valid && verification.verifiedPass ? 0 : 1;
}

async function handleMcp() {
  const { startMcpServer } = await import("../src/mcp/server.mjs");
  if (typeof startMcpServer !== "function") {
    throw new Error("MCP server entrypoint startMcpServer() not found in src/mcp/server.mjs.");
  }
  await startMcpServer();
}

async function handleNexusConfig(flags) {
  const { generateNexusConfigs } = await import("../src/nexus/exporter.mjs");
  const gatewayOrigin = process.env.FLASHPOINT_GATEWAY_URL || "http://localhost:4310";
  const configs = generateNexusConfigs({
    routingMode: flags.mode,
    servingTier: flags.tier,
    loraModel: flags.lora,
    gatewayOrigin
  });

  const mcpFallback = {
    command: "claude mcp add flashpoint -- node ./bin/flashpoint.mjs mcp",
    configPath: ".mcp.json",
    configJson: JSON.stringify(
      {
        mcpServers: {
          flashpoint: {
            command: "node",
            args: ["./bin/flashpoint.mjs", "mcp"]
          }
        }
      },
      null,
      2
    )
  };
  const mcpConfig = configs.mcp || mcpFallback;

  if (flags.json) {
    process.stdout.write(JSON.stringify({ ...configs, mcp: mcpConfig }, null, 2) + "\n");
    return;
  }

  const sections = [];
  sections.push(
    `=== Fireworks Nexus CLI & Gateway Config (mode: ${flags.mode}, tier: ${flags.tier}${flags.lora ? `, lora: ${flags.lora}` : ""}) ===`
  );
  sections.push(`Install: ${configs.installCommand}`);
  sections.push(`Auth:    ${configs.loginCommand}`);

  if (flags.harness === "all" || flags.harness === "claude") {
    sections.push("");
    sections.push("[Claude Code]");
    sections.push(`CLI:  ${configs.claudeCode.command}`);
    sections.push(`File: ${configs.claudeCode.settingsPath}`);
    sections.push(JSON.stringify(configs.claudeCode.settingsJson, null, 2));
  }

  if (flags.harness === "all" || flags.harness === "codex") {
    sections.push("");
    sections.push("[Codex CLI]");
    sections.push(`CLI:  ${configs.codex.command}`);
    sections.push(`File: ${configs.codex.configPath}`);
    sections.push(configs.codex.configToml.trimEnd());
  }

  if (flags.harness === "all" || flags.harness === "opencode") {
    sections.push("");
    sections.push("[OpenCode]");
    sections.push(`CLI:  ${configs.openCode.command}`);
    sections.push(`File: ${configs.openCode.configPath}`);
    sections.push(JSON.stringify(configs.openCode.configJson, null, 2));
  }

  if (flags.harness === "all" || flags.harness === "mcp") {
    sections.push("");
    sections.push("[MCP Server]");
    sections.push(`CLI:  ${mcpConfig.command}`);
    sections.push(`File: ${mcpConfig.configPath}`);
    sections.push(
      typeof mcpConfig.configJson === "string"
        ? mcpConfig.configJson
        : JSON.stringify(mcpConfig.configJson, null, 2)
    );
  }

  if (flags.harness === "all") {
    sections.push("");
    sections.push("[OpenAI Verification Gateway cURL]");
    sections.push(configs.gatewayCurl.trimEnd());
    if (configs.anthropicCurl) {
      sections.push("");
      sections.push("[Anthropic Messages Verification Gateway cURL]");
      sections.push(configs.anthropicCurl.trimEnd());
    }
  }

  process.stdout.write(sections.join("\n") + "\n");
}

async function main() {
  const { positionals, flags } = parseCliArgs(process.argv.slice(2));
  const command = positionals[0];

  if (flags.help || !command || command === "help") {
    printHelp();
    return;
  }

  switch (command) {
    case "list":
      await handleList(flags);
      break;
    case "race":
      await handleRace(positionals, flags);
      break;
    case "fix":
      await handleFix(positionals, flags);
      break;
    case "mutate":
      await handleMutate(positionals, flags);
      break;
    case "ci":
      await handleCi(positionals, flags);
      break;
    case "verify-receipt":
      await handleVerifyReceipt(positionals, flags);
      break;
    case "mcp":
      await handleMcp();
      break;
    case "nexus-config":
      await handleNexusConfig(flags);
      break;
    default:
      throw new Error(`Unknown command "${command}". Run "flashpoint --help" for usage.`);
  }
}

main().catch((err) => {
  process.stderr.write(`flashpoint error: ${err?.message || String(err)}\n`);
  process.exit(1);
});

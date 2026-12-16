#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { MODELS } from "../src/contracts.mjs";

function parseArgs(argv) {
  const options = {
    mode: "open-weight",
    replay: false,
    writeDoc: false,
    json: false,
    help: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--replay") {
      options.replay = true;
    } else if (arg === "--write-doc") {
      options.writeDoc = true;
    } else if (arg === "--json") {
      options.json = true;
    } else if (arg === "--mode") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("Missing value for --mode");
      }
      options.mode = next;
      i += 1;
    } else if (arg.startsWith("--mode=")) {
      options.mode = arg.slice("--mode=".length);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (options.mode !== "open-weight" && options.mode !== "nexus-auto") {
    throw new Error(`Invalid --mode "${options.mode}". Expected "open-weight" or "nexus-auto".`);
  }

  return options;
}

function buildMarkdownReport({ rows, aggregate, routingMode, executionMode, generatedAt }) {
  const modeLabel =
    executionMode === "live"
      ? "Live Fireworks API (`1,200+ tok/s`)"
      : "Recorded benchmark replay (paced at Fireworks Ultra-fast `~1,200 tok/s` + real `node:test` TAP sandbox)";

  const header = [
    "# Flashpoint 5-Scenario CEGIS Benchmark Results",
    "",
    `- **Generated**: ${generatedAt}`,
    `- **Routing Track**: \`${routingMode}\``,
    `- **Execution Mode**: ${modeLabel}`,
    `- **Verified Winners**: ${aggregate.verifiedCount}/${aggregate.totalScenarios} (100% TAP pass)`,
    "",
    "## Summary Table",
    "",
    "| Scenario | Domain | Winner (Model) | CEGIS Rounds | Counterexamples Caught | Peak tok/s | Wall (ms) | Legacy 45 tok/s (ms) | Speedup | Cost Saved | TAP Score |",
    "|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|"
  ];

  const tableRows = rows.map((r) => {
    const modelLabel = MODELS[r.winnerModelId]?.label || r.winnerModelId;
    return `| \`${r.scenarioId}\` | ${r.domain} | \`${r.winnerStrategy}\` (${modelLabel}) | ${r.cegisRoundsUsed} | ${r.counterexamplesCaught} | ${r.peakTokPerSec} | ${r.wallMs} | ${r.legacyWallMs} | ${r.speedupFactor}x | ${r.costSavedPct}% | ${r.testsPassed}/${r.testsRun} |`;
  });

  const totals = [
    "",
    "## Aggregate Metrics",
    "",
    `- **Average Speedup vs 45 tok/s**: **${aggregate.avgSpeedupFactor}x**`,
    `- **Median / Peak Throughput**: **${aggregate.avgPeakTokPerSec} tok/s** avg peak / **${aggregate.maxPeakTokPerSec} tok/s** max`,
    `- **Total Flashpoint Wall Time (all 5 scenarios)**: **${aggregate.totalWallMs} ms** vs **${aggregate.totalLegacyWallMs} ms** at 45 tok/s`,
    `- **Total Cost**: **$${aggregate.totalCostUsd}** vs **$${aggregate.totalFrontierCostUsd}** closed frontier (**${aggregate.avgCostSavedPct}%** saved)`,
    `- **CEGIS Round-2 Repairs Triggered**: **${aggregate.cegisRepairsTriggered}**`,
    ""
  ];

  return [...header, ...tableRows, ...totals].join("\n");
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(
      "Usage: node scripts/benchmark.mjs [--mode open-weight|nexus-auto] [--replay] [--write-doc] [--json]\n"
    );
    return;
  }

  const [{ listScenarios, getScenarioById }, { runSpeculativeRace }, verifier] = await Promise.all([
    import("../src/scenarios/index.mjs"),
    import("../src/nexus/racer.mjs"),
    import("../src/sandbox/verifier.mjs")
  ]);

  const scenarioSummaries = listScenarios();
  assert.equal(
    scenarioSummaries.length,
    5,
    `Expected 5 production scenarios, found ${scenarioSummaries.length}`
  );

  const executionMode = options.replay || !process.env.FIREWORKS_API_KEY ? "replay" : "auto";
  const credentials = {
    apiKey: process.env.FIREWORKS_API_KEY || "",
    anthropicApiKey: process.env.ANTHROPIC_API_KEY || "",
    openaiApiKey: process.env.OPENAI_API_KEY || ""
  };

  const rows = [];
  for (const item of scenarioSummaries) {
    const scenario = getScenarioById(item.id);
    assert.ok(scenario, `Scenario "${item.id}" could not be loaded`);

    let completePayload = null;
    let routeModeUsed = executionMode;
    const ret = await runSpeculativeRace({
      scenario,
      buggyCode: scenario.buggyCode,
      baselineTests: scenario.baselineTests,
      stackTrace: scenario.stackTrace || "",
      routingMode: options.mode,
      executionMode,
      credentials,
      verifier,
      onEvent(eventName, data) {
        if (eventName === "route" && data?.executionMode) {
          routeModeUsed = data.executionMode;
        } else if (eventName === "complete") {
          completePayload = data;
        }
      }
    });

    const result = completePayload || ret;
    const winner = result?.winner;
    const summary = result?.summaryMetrics || {};

    assert.ok(winner, `Scenario "${scenario.id}" produced no winner`);
    assert.equal(
      winner.passedAll,
      true,
      `Scenario "${scenario.id}" winner failed full TAP verification (${winner.totalTestsPassed}/${winner.totalTestsRun})`
    );

    rows.push({
      scenarioId: scenario.id,
      title: scenario.title,
      domain: scenario.domain,
      executionMode: routeModeUsed,
      winnerStrategy: winner.strategy || winner.lane || "unknown",
      winnerModelId: winner.modelId || "unknown",
      cegisRoundsUsed: result.cegisRoundsUsed ?? (result.cegisRepair ? 2 : 1),
      counterexamplesCaught: result.counterexamplesCaught ?? (result.cegisRepair ? 1 : 0),
      peakTokPerSec: Math.round(summary.peakTokPerSec || winner.tokPerSec || 0),
      wallMs: Math.round(summary.wallMs || 0),
      legacyWallMs: Math.round(summary.legacyWallMs || 0),
      speedupFactor: Number(summary.speedupFactor || 0),
      totalCostUsd: Number(summary.totalCostUsd || 0),
      frontierCostUsd: Number(summary.frontierCostUsd || 0),
      costSavedPct: Number(summary.costSavedPct || 0),
      testsPassed: winner.totalTestsPassed ?? 0,
      testsRun: winner.totalTestsRun ?? 0,
      cegisRepairTriggered: Boolean(result.cegisRepair)
    });
  }

  const verifiedCount = rows.filter((r) => r.testsPassed === r.testsRun && r.testsRun > 0).length;
  assert.equal(verifiedCount, 5, `Expected 5/5 verified winners, got ${verifiedCount}/5`);

  const totalWallMs = rows.reduce((sum, r) => sum + r.wallMs, 0);
  const totalLegacyWallMs = rows.reduce((sum, r) => sum + r.legacyWallMs, 0);
  const totalCostUsd = Number(rows.reduce((sum, r) => sum + r.totalCostUsd, 0).toFixed(6));
  const totalFrontierCostUsd = Number(
    rows.reduce((sum, r) => sum + r.frontierCostUsd, 0).toFixed(6)
  );
  const avgSpeedupFactor = Number(
    (rows.reduce((sum, r) => sum + r.speedupFactor, 0) / rows.length).toFixed(1)
  );
  const avgPeakTokPerSec = Math.round(
    rows.reduce((sum, r) => sum + r.peakTokPerSec, 0) / rows.length
  );
  const maxPeakTokPerSec = Math.max(...rows.map((r) => r.peakTokPerSec));
  const avgCostSavedPct = Number(
    (rows.reduce((sum, r) => sum + r.costSavedPct, 0) / rows.length).toFixed(1)
  );
  const cegisRepairsTriggered = rows.filter((r) => r.cegisRepairTriggered).length;

  const aggregate = {
    totalScenarios: rows.length,
    verifiedCount,
    totalWallMs,
    totalLegacyWallMs,
    avgSpeedupFactor,
    avgPeakTokPerSec,
    maxPeakTokPerSec,
    totalCostUsd,
    totalFrontierCostUsd,
    avgCostSavedPct,
    cegisRepairsTriggered
  };

  const effectiveExecutionMode = rows.some((r) => r.executionMode === "live") ? "live" : "replay";
  const generatedAt = new Date().toISOString();
  const markdown = buildMarkdownReport({
    rows,
    aggregate,
    routingMode: options.mode,
    executionMode: effectiveExecutionMode,
    generatedAt
  });

  if (options.writeDoc) {
    const outPath = path.resolve(process.cwd(), "docs/BENCHMARKS.md");
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(
      outPath,
      `${markdown}\n## Raw JSON Summary\n\n\`\`\`json\n${JSON.stringify({ aggregate, scenarios: rows }, null, 2)}\n\`\`\`\n`,
      "utf8"
    );
  }

  if (options.json) {
    process.stdout.write(JSON.stringify({ generatedAt, routingMode: options.mode, executionMode: effectiveExecutionMode, aggregate, scenarios: rows }, null, 2) + "\n");
    return;
  }

  process.stdout.write(markdown + "\n");
  process.stdout.write("## JSON Summary\n\n");
  process.stdout.write(JSON.stringify({ aggregate, scenarios: rows }, null, 2) + "\n");
}

main().catch((err) => {
  process.stderr.write(`benchmark error: ${err?.stack || err?.message || String(err)}\n`);
  process.exit(1);
});

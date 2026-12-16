import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  FIREWORKS_DEFAULT_BASE_URL,
  MODELS,
  STRATEGIES,
  VIRTUAL_GATEWAY_MODELS,
  compareAgainstFrontier,
  estimateCostUsd,
  estimateFrontierBaseline,
  listModels
} from "../src/nexus/catalog.mjs";
import {
  parseCandidatePayload,
  pingFireworksKey,
  streamCegisRepair,
  streamPatchCandidate
} from "../src/nexus/client.mjs";
import { generateNexusConfigs } from "../src/nexus/exporter.mjs";
import { runSpeculativeRace } from "../src/nexus/racer.mjs";
import { routeIncident } from "../src/nexus/router.mjs";
import { createAppServer } from "../src/server.mjs";

function makeMockScenario() {
  return {
    id: "webhook-idempotency",
    title: "Webhook Idempotency Race",
    domain: "payments",
    severity: "P1",
    summary: "Concurrent webhook deliveries double-charge and poison lock on error.",
    stackTrace: "Error: duplicate charge for evt_123 at processWebhook (target.mjs:14:9)",
    buggyCode: [
      "const processed = new Set();",
      "export async function processWebhook(id, fn) {",
      "  if (processed.has(id)) return { duplicate: true };",
      "  const res = await fn();",
      "  processed.add(id);",
      "  return res;",
      "}"
    ].join("\n"),
    baselineTests: [
      'import test from "node:test";',
      'import assert from "node:assert/strict";',
      'import { processWebhook } from "./target.mjs";',
      'test("dedupes concurrent calls", async () => { assert.ok(processWebhook); });'
    ].join("\n"),
    adversarialTests: [
      'import test from "node:test";',
      'import assert from "node:assert/strict";',
      'import { processWebhook } from "./target.mjs";',
      'test("cleans up inflight lock on transient error", async () => { assert.ok(processWebhook); });'
    ].join("\n"),
    candidates: {
      surgical: {
        modelId: "deepseek-v4p1-flash-1017-ultrafast",
        rationale: "Add inflight map deduplication for concurrent deliveries.",
        patchedCode: [
          "const processed = new Set();",
          "const inflight = new Map();",
          "export async function processWebhook(id, fn) {",
          "  if (processed.has(id)) return { duplicate: true };",
          "  if (inflight.has(id)) return inflight.get(id);",
          "  const p = Promise.resolve().then(fn);",
          "  inflight.set(id, p);",
          "  const res = await p;",
          "  processed.add(id);",
          "  inflight.delete(id);",
          "  return res;",
          "}"
        ].join("\n"),
        repairedCode: [
          "const processed = new Set();",
          "const inflight = new Map();",
          "export async function processWebhook(id, fn) {",
          "  if (processed.has(id)) return { duplicate: true };",
          "  if (inflight.has(id)) return inflight.get(id);",
          "  const p = Promise.resolve().then(fn);",
          "  inflight.set(id, p);",
          "  try {",
          "    const res = await p;",
          "    processed.add(id);",
          "    return res;",
          "  } finally {",
          "    inflight.delete(id);",
          "  }",
          "}"
        ].join("\n"),
        repairRationale: "Wrap inflight await in try/finally so transient failures evict the lock."
      },
      hardened: {
        modelId: "kimi-k3p1-pro-ultrafast",
        rationale: "Full inflight lock + finally cleanup + error guard + bounded cache.",
        patchedCode: [
          "const processed = new Set();",
          "const inflight = new Map();",
          "export async function processWebhook(id, fn) {",
          "  if (!id) throw new Error('missing id');",
          "  if (processed.has(id)) return { duplicate: true };",
          "  if (inflight.has(id)) return inflight.get(id);",
          "  const p = Promise.resolve().then(fn);",
          "  inflight.set(id, p);",
          "  try {",
          "    const res = await p;",
          "    processed.add(id);",
          "    return res;",
          "  } finally {",
          "    inflight.delete(id);",
          "  }",
          "}"
        ].join("\n")
      },
      adversarial: {
        modelId: "glm-fast-latest",
        rationale: "Synthesize transient error retry counterexample + defensive guard.",
        patchedCode: [
          "const processed = new Set();",
          "const inflight = new Map();",
          "export async function processWebhook(id, fn) {",
          "  if (processed.has(id)) return { duplicate: true };",
          "  if (inflight.has(id)) return inflight.get(id);",
          "  const p = Promise.resolve().then(fn);",
          "  inflight.set(id, p);",
          "  try {",
          "    const res = await p;",
          "    processed.add(id);",
          "    return res;",
          "  } finally {",
          "    inflight.delete(id);",
          "  }",
          "}"
        ].join("\n"),
        adversarialTests: [
          'import test from "node:test";',
          'import assert from "node:assert/strict";',
          'import { processWebhook } from "./target.mjs";',
          'test("cleans up inflight lock on transient error", async () => { assert.ok(processWebhook); });'
        ].join("\n")
      }
    }
  };
}

function makeMockVerifier() {
  return {
    async runBaseline({ buggyCode }) {
      const hasInflight = buggyCode.includes("inflight");
      const hasFinally = buggyCode.includes("finally");
      const ok = hasInflight || buggyCode.includes("already-green");
      return {
        passed: ok,
        passedCount: ok ? 2 : 1,
        failedCount: ok ? 0 : 1,
        totalCount: 2,
        timedOut: false,
        durationMs: 18,
        cases: [
          { name: "handles normal webhook", ok: true, diagnostic: "" },
          {
            name: "dedupes concurrent webhook deliveries",
            ok,
            diagnostic: ok ? "" : "Expected 1 execution, observed 2"
          }
        ],
        rawOutput: ok ? "ok 1\nok 2\n" : "ok 1\nnot ok 2\n",
        exitCode: ok ? 0 : 1,
        hasFinally
      };
    },
    async verifyCandidate({ buggyCode, patchedCode, adversarialTests }) {
      const hasInflight = patchedCode.includes("inflight") || patchedCode.includes("already-green");
      const hasFinally = patchedCode.includes("finally") || patchedCode.includes("already-green");
      const hasAdv = Boolean(adversarialTests && adversarialTests.trim());

      const passedBaseline = hasInflight;
      const passedAdversarial = hasAdv ? hasFinally : true;
      const baselineCount = 2;
      const advCount = hasAdv ? 2 : 0;
      const baselinePassed = passedBaseline ? 2 : 1;
      const advPassed = hasAdv ? (passedAdversarial ? 2 : 0) : 0;

      const origLines = String(buggyCode || "").split("\n").length;
      const newLines = String(patchedCode || "").split("\n").length;
      const changedLines = Math.max(1, Math.abs(newLines - origLines) + (patchedCode.includes("!id") ? 4 : 2));

      return {
        baselineResult: {
          passed: passedBaseline,
          passedCount: baselinePassed,
          failedCount: baselineCount - baselinePassed,
          totalCount: baselineCount,
          durationMs: 15,
          cases: [
            { name: "handles normal webhook", ok: true, diagnostic: "" },
            {
              name: "dedupes concurrent webhook deliveries",
              ok: passedBaseline,
              diagnostic: passedBaseline ? "" : "Duplicate charge"
            }
          ]
        },
        adversarialResult: hasAdv
          ? {
              passed: passedAdversarial,
              passedCount: advPassed,
              failedCount: advCount - advPassed,
              totalCount: advCount,
              durationMs: 16,
              cases: [
                {
                  name: "cleans up inflight lock on transient error",
                  ok: passedAdversarial,
                  diagnostic: passedAdversarial ? "" : "Poisoned inflight entry remained after rejection"
                },
                {
                  name: "allows retry after transient gateway 503",
                  ok: passedAdversarial,
                  diagnostic: passedAdversarial ? "" : "Retry re-used rejected promise"
                }
              ]
            }
          : null,
        passedBaseline,
        passedAdversarial,
        passedAll: passedBaseline && passedAdversarial,
        totalTestsPassed: baselinePassed + advPassed,
        totalTestsRun: baselineCount + advCount,
        sandboxMs: 22,
        diff: {
          unifiedDiff: `--- a/target.mjs\n+++ b/target.mjs\n@@ -1,3 +1,5 @@\n+// patched (${changedLines} lines)`,
          additions: changedLines,
          deletions: 0,
          changedLines
        }
      };
    }
  };
}

test("catalog re-exports contracts, filters open-weight models, and compares vs 45 tok/s frontier", () => {
  assert.ok(MODELS["deepseek-v4p1-flash-1017-ultrafast"]);
  assert.ok(STRATEGIES.cegis_repair);
  assert.equal(VIRTUAL_GATEWAY_MODELS.length, 3);
  assert.equal(FIREWORKS_DEFAULT_BASE_URL, "https://api.fireworks.ai/inference/v1");
  assert.ok(estimateCostUsd("deepseek-v4p1-flash-1017-ultrafast", 1000, 1000) > 0);
  assert.ok(estimateFrontierBaseline({ completionTokens: 1000 }).wallMs > 20000);

  const openWeight = listModels({ openWeightOnly: true });
  assert.equal(openWeight.length, 4);
  assert.ok(openWeight.every((m) => m.openWeight === true));

  const allUsable = listModels();
  assert.equal(allUsable.length, 5);
  assert.ok(allUsable.some((m) => m.id === "auto"));

  const cmp = compareAgainstFrontier({
    promptTokens: 2000,
    completionTokens: 1400,
    causalCompletionTokens: 1000,
    wallMs: 1200,
    causalRounds: 2
  });
  assert.ok(cmp.speedupFactor > 15);
  assert.ok(cmp.costSavedPct > 80);
  assert.ok(cmp.legacyWallMs > cmp.wallMs);
});

test("router computes deterministic AST complexity and supports open-weight vs nexus-auto", () => {
  const sampleCode = [
    "const inflight = new Map();",
    "export async function processWebhook(id, fn) {",
    "  if (inflight.has(id)) return inflight.get(id);",
    "  try { return await fn(); } catch (err) { throw err; }",
    "}"
  ].join("\n");

  const openWeightRoute = routeIncident({
    buggyCode: sampleCode,
    baselineTests: "test('ok', () => {})",
    stackTrace: "Error at processWebhook",
    routingMode: "open-weight"
  });

  assert.equal(openWeightRoute.routingMode, "open-weight");
  assert.ok(openWeightRoute.complexity.score > 0 && openWeightRoute.complexity.score <= 100);
  assert.ok(openWeightRoute.complexity.signals.includes("async-concurrency"));
  assert.ok(openWeightRoute.complexity.signals.includes("shared-state-synchronization"));
  assert.equal(openWeightRoute.lanes.surgical.modelId, "deepseek-v4p1-flash-1017-ultrafast");
  assert.equal(openWeightRoute.lanes.hardened.modelId, "kimi-k3p1-pro-ultrafast");
  assert.equal(openWeightRoute.lanes.adversarial.modelId, "glm-fast-latest");
  assert.equal(openWeightRoute.lanes.cegis_repair.modelId, "deepseek-v4p1-flash-1017-ultrafast");

  const nexusAutoRoute = routeIncident({
    buggyCode: sampleCode,
    routingMode: "nexus-auto"
  });
  assert.equal(nexusAutoRoute.routingMode, "nexus-auto");
  assert.equal(nexusAutoRoute.lanes.hardened.modelId, "auto");
  assert.equal(nexusAutoRoute.lanes.hardened.apiModel, "auto");
  assert.equal(nexusAutoRoute.lanes.hardened.openWeight, false);
  assert.equal(nexusAutoRoute.lanes.surgical.openWeight, true);
});

test("exporter generates valid Fireworks Nexus CLI configs and gateway curl", () => {
  const openCfg = generateNexusConfigs({
    routingMode: "open-weight",
    preferredModel: "deepseek-v4p1-flash-1017-ultrafast",
    gatewayOrigin: "http://127.0.0.1:4310"
  });
  assert.match(openCfg.installCommand, /nexus\.fireworks\.ai\/install\.sh/);
  assert.equal(openCfg.loginCommand, "nexus login");
  assert.match(openCfg.claudeCode.command, /nexus claude/);
  assert.match(openCfg.codex.configToml, /http:\/\/127\.0\.0\.1:4310\/v1/);
  assert.match(openCfg.gatewayCurl, /flashpoint\/cegis-ultrafast/);
  assert.equal(openCfg.mcp.command, "claude mcp add flashpoint -- node ./bin/flashpoint.mjs mcp");
  assert.equal(openCfg.mcp.configPath, ".mcp.json");
  const mcpParsed = JSON.parse(openCfg.mcp.configJson);
  assert.equal(mcpParsed.mcpServers.flashpoint.command, "node");
  assert.match(openCfg.anthropicCurl, /\/v1\/messages/);
  assert.match(openCfg.anthropicCurl, /anthropic-version: 2023-06-01/);
  assert.match(openCfg.anthropicCurl, /flashpoint\/cegis-ultrafast/);

  const claudeParsed = JSON.parse(openCfg.claudeCode.settingsJson);
  assert.equal(
    claudeParsed.env.ANTHROPIC_MODEL,
    "accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast"
  );
  const openCodeParsed = JSON.parse(openCfg.openCode.configJson);
  assert.equal(openCodeParsed.provider.flashpoint.options.baseURL, "http://127.0.0.1:4310/v1");

  const autoCfg = generateNexusConfigs({ routingMode: "nexus-auto" });
  assert.match(autoCfg.claudeCode.command, /--model auto/);
  assert.match(autoCfg.gatewayCurl, /flashpoint\/nexus-auto/);
  assert.match(autoCfg.anthropicCurl, /flashpoint\/nexus-auto/);
});

test("client parseCandidatePayload and replay streaming work accurately", async () => {
  const fromJson = parseCandidatePayload(
    '```json\n{"rationale":"Fix lock","patchedCode":"export const x = 1;","adversarialTests":"import test from \'node:test\';"}\n```'
  );
  assert.equal(fromJson.rationale, "Fix lock");
  assert.equal(fromJson.patchedCode, "export const x = 1;");
  assert.match(fromJson.adversarialTests, /node:test/);

  const fromFences = parseCandidatePayload(
    [
      "Added try/finally around inflight cleanup.",
      "```js",
      "export function ok() { return true; }",
      "```",
      "```js",
      'import test from "node:test";',
      'test("adv", () => {});',
      "```"
    ].join("\n")
  );
  assert.match(fromFences.rationale, /inflight cleanup/);
  assert.equal(fromFences.patchedCode, "export function ok() { return true; }");
  assert.match(fromFences.adversarialTests, /test\("adv"/);

  const missingPing = await pingFireworksKey({ apiKey: "" });
  assert.equal(missingPing.ok, false);
  assert.match(missingPing.error, /Missing Fireworks API key/);

  const tokenEvents = [];
  const cand = await streamPatchCandidate({
    strategy: "surgical",
    modelId: "deepseek-v4p1-flash-1017-ultrafast",
    buggyCode: "export const a = 1;",
    replayCandidate: {
      rationale: "Fixed",
      patchedCode: "export const a = 2;\nexport function run() { return a + 1; }"
    },
    executionMode: "replay",
    onToken: (ev) => tokenEvents.push(ev)
  });
  assert.equal(cand.executionMode, "replay");
  assert.ok(tokenEvents.length >= 1);
  assert.ok(cand.tokPerSec >= 960);
  assert.ok(cand.ttftMs >= 30);

  const repair = await streamCegisRepair({
    buggyCode: "export const a = 1;",
    failingCode: "export const a = 2;",
    counterexampleDiagnostic: "Failed on retry",
    replayRepair: {
      patchedCode: "export const a = 3;",
      rationale: "Repaired on counterexample"
    },
    executionMode: "replay"
  });
  assert.equal(repair.patchedCode, "export const a = 3;");
  assert.equal(repair.executionMode, "replay");
});

test("client live Fireworks API mode sends proper auth headers, gates provider keys to auto, and falls back cleanly", async () => {
  const capturedRequests = [];
  let failNextChat = false;

  const mockFw = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const rawBody = Buffer.concat(chunks).toString("utf8");
    capturedRequests.push({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: rawBody ? JSON.parse(rawBody) : null
    });

    if (req.method === "GET" && req.url === "/inference/v1/models") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast" }] }));
      return;
    }

    if (req.method === "POST" && req.url === "/inference/v1/chat/completions") {
      if (failNextChat) {
        failNextChat = false;
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "Simulated upstream 500" } }));
        return;
      }

      res.writeHead(200, { "Content-Type": "text/event-stream" });
      const payload = JSON.stringify({
        rationale: "Live Fireworks fix",
        patchedCode: "export const live = true;"
      });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: payload.slice(0, 20) } }] })}\n\n`);
      res.write(
        `data: ${JSON.stringify({
          choices: [{ delta: { content: payload.slice(20) } }],
          usage: { prompt_tokens: 120, completion_tokens: 40 }
        })}\n\n`
      );
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => mockFw.listen(0, "127.0.0.1", resolve));
  const { port } = mockFw.address();
  const baseUrl = `http://127.0.0.1:${port}/inference/v1`;

  try {
    const ping = await pingFireworksKey({ apiKey: "fw_test_123", baseUrl });
    assert.equal(ping.ok, true);
    assert.equal(ping.modelCount, 1);
    assert.equal(capturedRequests[0].headers["x-fireworks-api-key"], "fw_test_123");
    assert.equal(capturedRequests[0].headers.authorization, "Bearer fw_test_123");

    // Non-auto model MUST NOT receive x-anthropic-api-key / x-openai-api-key
    const openWeightLive = await streamPatchCandidate({
      strategy: "surgical",
      modelId: "deepseek-v4p1-flash-1017-ultrafast",
      buggyCode: "export const live = false;",
      apiKey: "fw_test_123",
      anthropicApiKey: "sk-ant-secret",
      openaiApiKey: "sk-oai-secret",
      baseUrl,
      executionMode: "live"
    });
    assert.equal(openWeightLive.executionMode, "live");
    assert.equal(openWeightLive.patchedCode, "export const live = true;");
    assert.equal(capturedRequests[1].headers["x-anthropic-api-key"], undefined);
    assert.equal(capturedRequests[1].headers["x-openai-api-key"], undefined);

    // "auto" model MUST forward x-anthropic-api-key / x-openai-api-key when supplied
    const autoLive = await streamPatchCandidate({
      strategy: "hardened",
      modelId: "auto",
      buggyCode: "export const live = false;",
      apiKey: "fw_test_123",
      anthropicApiKey: "sk-ant-secret",
      openaiApiKey: "sk-oai-secret",
      baseUrl,
      executionMode: "live"
    });
    assert.equal(autoLive.executionMode, "live");
    assert.equal(capturedRequests[2].headers["x-anthropic-api-key"], "sk-ant-secret");
    assert.equal(capturedRequests[2].headers["x-openai-api-key"], "sk-oai-secret");

    // HTTP failure falls back cleanly to replayCandidate with fallbackReason
    failNextChat = true;
    const fallbackRes = await streamPatchCandidate({
      strategy: "surgical",
      modelId: "deepseek-v4p1-flash-1017-ultrafast",
      buggyCode: "export const live = false;",
      replayCandidate: { patchedCode: "export const fallback = true;", rationale: "Replay fallback" },
      apiKey: "fw_test_123",
      baseUrl,
      executionMode: "live"
    });
    assert.equal(fallbackRes.executionMode, "replay");
    assert.equal(fallbackRes.patchedCode, "export const fallback = true;");
    assert.match(fallbackRes.fallbackReason, /HTTP 500/);
  } finally {
    await new Promise((resolve) => mockFw.close(resolve));
  }
});

test("racer executes Round-2 CEGIS when surgical passes baseline and fails adversarial", async () => {
  const scenario = makeMockScenario();
  const verifier = makeMockVerifier();
  const events = [];

  const result = await runSpeculativeRace({
    scenario,
    routingMode: "open-weight",
    executionMode: "replay",
    verifier,
    onEvent: (type, data) => events.push({ type, data })
  });

  const eventTypes = events.map((e) => e.type);
  assert.equal(eventTypes[0], "route");
  assert.equal(eventTypes[1], "baseline");
  assert.ok(eventTypes.includes("token"));
  assert.equal(eventTypes.filter((t) => t === "lane_verified").length, 3);
  assert.ok(eventTypes.includes("cegis_repair"));
  assert.equal(eventTypes[eventTypes.length - 1], "complete");

  assert.equal(result.cegisRoundsUsed, 2);
  assert.ok(result.counterexamplesCaught >= 1);
  assert.ok(result.cegisRepair);
  assert.equal(result.cegisRepair.beforeScore, "2/4");
  assert.equal(result.cegisRepair.afterScore, "4/4");
  assert.equal(result.cegisRepair.passedAll, true);
  assert.equal(result.winner.passedAll, true);
  assert.equal(result.winner.strategy, "cegis_repair");
  assert.ok(result.summaryMetrics.speedupFactor > 1);
  assert.ok(result.nexusConfig.claudeCode.command.includes("nexus claude"));
});

test("racer handles already-passing custom code cleanly without unnecessary Round-2 CEGIS", async () => {
  const verifier = makeMockVerifier();
  const result = await runSpeculativeRace({
    buggyCode: "export const ok = 'already-green';",
    baselineTests: 'import test from "node:test"; test("ok", () => {});',
    routingMode: "nexus-auto",
    executionMode: "replay",
    verifier
  });

  assert.equal(result.baseline.passed, true);
  assert.equal(result.cegisRoundsUsed, 1);
  assert.equal(result.cegisRepair, null);
  assert.equal(result.winner.passedAll, true);
  assert.equal(result.route.lanes.hardened.modelId, "auto");
});

test("createAppServer serves static assets, blocks path traversal, and implements all API & /v1 gateway routes", async () => {
  const tmpPublic = await fs.mkdtemp(path.join(os.tmpdir(), "flashpoint-pub-"));
  await fs.writeFile(path.join(tmpPublic, "index.html"), "<!doctype html><title>Flashpoint</title>");

  const scenario = makeMockScenario();
  const verifier = makeMockVerifier();
  const server = createAppServer({
    publicDir: tmpPublic,
    scenariosModule: {
      SCENARIOS: [scenario],
      listScenarios: () => [scenario],
      getScenarioById: (id) => (id === scenario.id ? scenario : null)
    },
    verifierModule: verifier,
    mutatorModule: {
      mutateCode: (code) => ({
        mutated: true,
        mutatedCode: `${code}\n// mutated fault`,
        description: "Injected test fault",
        lineNumber: 1,
        diff: { unifiedDiff: "@@ -1 +1 @@\n+// mutated fault", additions: 1, deletions: 0, changedLines: 1 }
      })
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // Static root & path traversal protection
    const rootRes = await fetch(`${base}/`);
    assert.equal(rootRes.status, 200);
    assert.match(await rootRes.text(), /Flashpoint/);

    const travRes = await fetch(`${base}/../package.json`);
    assert.ok(travRes.status === 403 || travRes.status === 404);

    // Health
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.virtualModels.length, 3);

    // Scenarios
    const scenariosBody = await (await fetch(`${base}/api/scenarios`)).json();
    assert.equal(scenariosBody.scenarios.length, 1);
    assert.equal(scenariosBody.scenarios[0].id, "webhook-idempotency");

    // Ping (missing key)
    const pingRes = await (
      await fetch(`${base}/api/nexus/ping`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: "" })
      })
    ).json();
    assert.equal(pingRes.ok, false);

    // Nexus Config
    const cfgRes = await (
      await fetch(`${base}/api/nexus/config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routingMode: "nexus-auto" })
      })
    ).json();
    assert.equal(cfgRes.routingMode, "nexus-auto");
    assert.match(cfgRes.gatewayCurl, /flashpoint\/nexus-auto/);

    // Sandbox run
    const sbxRes = await (
      await fetch(`${base}/api/sandbox/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: scenario.buggyCode, testCode: scenario.baselineTests })
      })
    ).json();
    assert.equal(sbxRes.passed, false);

    // Sandbox mutate
    const mutRes = await (
      await fetch(`${base}/api/sandbox/mutate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: scenario.buggyCode, testCode: scenario.baselineTests })
      })
    ).json();
    assert.equal(mutRes.mutated, true);
    assert.ok(mutRes.baselineResult);

    // SSE Race
    const raceRes = await fetch(`${base}/api/race`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenarioId: "webhook-idempotency",
        routingMode: "open-weight",
        executionMode: "replay"
      })
    });
    assert.equal(raceRes.status, 200);
    assert.match(raceRes.headers.get("content-type"), /text\/event-stream/);
    const sseText = await raceRes.text();
    assert.match(sseText, /event: route/);
    assert.match(sseText, /event: baseline/);
    assert.match(sseText, /event: lane_verified/);
    assert.match(sseText, /event: cegis_repair/);
    assert.match(sseText, /event: complete/);

    // /v1/models
    const v1Models = await (await fetch(`${base}/v1/models`)).json();
    assert.equal(v1Models.object, "list");
    assert.ok(v1Models.data.some((m) => m.id === "flashpoint/cegis-ultrafast"));
    assert.ok(v1Models.data.some((m) => m.id === "flashpoint/nexus-auto"));

    // /v1/chat/completions (JSON)
    const v1Res = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer demo-replay"
      },
      body: JSON.stringify({
        model: "flashpoint/nexus-auto",
        messages: [{ role: "user", content: "Verify webhook-idempotency" }]
      })
    });
    assert.equal(v1Res.status, 200);
    assert.ok(v1Res.headers.get("x-flashpoint-winner-model"));
    assert.equal(v1Res.headers.get("x-flashpoint-cegis-rounds"), "2");
    assert.equal(v1Res.headers.get("x-flashpoint-tests-passed"), "4/4");
    assert.ok(Number(v1Res.headers.get("x-flashpoint-tok-per-sec")) >= 900);
    assert.ok(Number(v1Res.headers.get("x-flashpoint-cost-saved-pct")) > 0);
    assert.equal(v1Res.headers.get("x-flashpoint-execution-mode"), "replay");

    const v1Json = await v1Res.json();
    assert.equal(v1Json.object, "chat.completion");
    assert.equal(v1Json.flashpoint.cegisRoundsUsed, 2);
    assert.match(v1Json.choices[0].message.content, /Unified Diff/);

    // /v1/chat/completions (stream: true)
    const v1StreamRes = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer demo-replay"
      },
      body: JSON.stringify({
        model: "flashpoint/cegis-ultrafast",
        stream: true,
        messages: [{ role: "user", content: "Verify webhook-idempotency" }]
      })
    });
    assert.equal(v1StreamRes.status, 200);
    assert.match(v1StreamRes.headers.get("content-type"), /text\/event-stream/);
    assert.equal(v1StreamRes.headers.get("x-flashpoint-cegis-rounds"), "2");
    const streamBody = await v1StreamRes.text();
    assert.match(streamBody, /chat\.completion\.chunk/);
    assert.match(streamBody, /data: \[DONE\]/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpPublic, { recursive: true, force: true });
  }
});

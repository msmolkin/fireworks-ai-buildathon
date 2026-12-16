import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import {
  MODELS,
  SPOT_PREEMPTION_FALLBACK_MAP,
  VIRTUAL_GATEWAY_MODELS,
  estimateCostUsd,
  isValidFireworksLoraId
} from "../src/nexus/catalog.mjs";
import {
  resolveModelSpec,
  streamCegisRepair,
  streamPatchCandidate
} from "../src/nexus/client.mjs";
import { routeIncident } from "../src/nexus/router.mjs";
import { getScenarioById } from "../src/scenarios/index.mjs";
import { createAppServer } from "../src/server.mjs";

async function startTestServer() {
  const server = createAppServer({ port: 0 });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

function parseSseText(raw) {
  const events = [];
  const blocks = raw.split(/\n\n+/);
  for (const block of blocks) {
    if (!block.trim()) continue;
    let event = "message";
    const dataLines = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) {
        event = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length > 0) {
      events.push({ event, data: JSON.parse(dataLines.join("\n")) });
    }
  }
  return events;
}

test("Spot tier contracts, Serverless LoRA validation, and 50%-off cost savings", () => {
  assert.ok(MODELS["deepseek-v4p1-flash-1017-us-spot"]);
  assert.ok(MODELS["kimi-k3p1-pro-us-spot"]);
  assert.ok(MODELS["glm-5p3-us-spot"]);
  assert.equal(MODELS["deepseek-v4p1-flash-1017-us-spot"].servingTier, "spot");

  const spotVirtual = VIRTUAL_GATEWAY_MODELS.find((m) => m.id === "flashpoint/cegis-spot");
  assert.ok(spotVirtual);
  assert.equal(spotVirtual.routingMode, "open-weight");
  assert.equal(spotVirtual.servingTier, "spot");

  assert.equal(
    SPOT_PREEMPTION_FALLBACK_MAP["deepseek-v4p1-flash-1017-us-spot"],
    "deepseek-v4p1-flash-1017-ultrafast"
  );
  assert.equal(
    SPOT_PREEMPTION_FALLBACK_MAP["kimi-k3p1-pro-us-spot"],
    "kimi-k3p1-pro-ultrafast"
  );
  assert.equal(SPOT_PREEMPTION_FALLBACK_MAP["glm-5p3-us-spot"], "glm-fast-latest");

  const spotCost = estimateCostUsd("deepseek-v4p1-flash-1017-us-spot", 1_000_000, 1_000_000);
  const ultraCost = estimateCostUsd("deepseek-v4p1-flash-1017-ultrafast", 1_000_000, 1_000_000);
  assert.equal(spotCost, 0.38);
  assert.equal(ultraCost, 0.9);
  assert.ok(spotCost < ultraCost * 0.5);

  assert.equal(isValidFireworksLoraId("accounts/acme/models/cwe-repair-lora"), true);
  assert.equal(isValidFireworksLoraId("accounts/acme_1/models/forge.v1-rc"), true);
  assert.equal(isValidFireworksLoraId("not-a-lora"), false);
  assert.equal(isValidFireworksLoraId("accounts/acme/routers/foo"), false);
  assert.equal(isValidFireworksLoraId(""), false);

  const loraCost = estimateCostUsd("accounts/acme/models/cwe-repair-lora", 1_000_000, 1_000_000);
  assert.equal(loraCost, 0.9);
});

test("router handles *-us-spot routing, Serverless LoRA Lane A override, and CWE advisory on sql-null-filter", () => {
  const sqlFilter = getScenarioById("sql-null-filter");
  const webhook = getScenarioById("webhook-idempotency");
  assert.ok(sqlFilter && webhook);

  const ultraRoute = routeIncident({
    buggyCode: sqlFilter.buggyCode,
    baselineTests: sqlFilter.baselineTests,
    stackTrace: sqlFilter.stackTrace,
    routingMode: "open-weight",
    servingTier: "ultrafast"
  });

  const spotRoute = routeIncident({
    buggyCode: sqlFilter.buggyCode,
    baselineTests: sqlFilter.baselineTests,
    stackTrace: sqlFilter.stackTrace,
    routingMode: "open-weight",
    servingTier: "spot"
  });

  assert.equal(spotRoute.servingTier, "spot");
  assert.equal(spotRoute.lanes.surgical.modelId, "deepseek-v4p1-flash-1017-us-spot");
  assert.equal(spotRoute.lanes.hardened.modelId, "kimi-k3p1-pro-us-spot");
  assert.equal(spotRoute.lanes.adversarial.modelId, "glm-5p3-us-spot");
  assert.equal(spotRoute.lanes.cegis_repair.modelId, "deepseek-v4p1-flash-1017-us-spot");
  assert.equal(spotRoute.nexusDecision.servingTier, "spot");
  assert.ok(
    spotRoute.nexusDecision.estimatedTrackCostUsd <
      ultraRoute.nexusDecision.estimatedTrackCostUsd * 0.6
  );

  // CWE / Forge-cyber-1 advisory on sql-null-filter, null on non-security code
  assert.equal(spotRoute.nexusDecision.securitySignalDetected, true);
  assert.match(spotRoute.nexusDecision.securityAdvisory, /Forge-cyber-1/);
  assert.match(spotRoute.nexusDecision.securityAdvisory, /Cyber Access Program/);
  assert.match(spotRoute.nexusDecision.securityAdvisory, /DeepSeek V4\.1 Flash/);

  const nonSecurityRoute = routeIncident({
    buggyCode: "export function add(a, b) { return a + b; }",
    routingMode: "open-weight"
  });
  assert.equal(nonSecurityRoute.nexusDecision.securitySignalDetected, false);
  assert.equal(nonSecurityRoute.nexusDecision.securityAdvisory, null);

  // Serverless LoRA override
  const loraId = "accounts/acme/models/cwe-repair-lora";
  const loraRoute = routeIncident({
    buggyCode: sqlFilter.buggyCode,
    baselineTests: sqlFilter.baselineTests,
    stackTrace: sqlFilter.stackTrace,
    routingMode: "open-weight",
    servingTier: "spot",
    loraModel: loraId
  });
  assert.equal(loraRoute.loraAdapter, loraId);
  assert.equal(loraRoute.lanes.surgical.modelId, loraId);
  assert.equal(loraRoute.lanes.surgical.apiModel, loraId);
  assert.equal(loraRoute.lanes.surgical.isLora, true);
  assert.equal(loraRoute.lanes.surgical.modelLabel, "Serverless LoRA (cwe-repair-lora)");
  assert.equal(loraRoute.nexusDecision.loraAdapter, loraId);
  assert.match(loraRoute.nexusDecision.securityAdvisory, /accounts\/acme\/models\/cwe-repair-lora/);
});

test("client resolves Serverless LoRA, paces Spot replay authentically, and auto-recovers from 503/429 preemption", async () => {
  const loraId = "accounts/acme/models/cwe-repair-lora";
  const loraSpec = resolveModelSpec(loraId);
  assert.equal(loraSpec.id, loraId);
  assert.equal(loraSpec.apiModel, loraId);
  assert.equal(loraSpec.label, "Serverless LoRA");
  assert.equal(loraSpec.targetTokPerSec, 980);
  assert.equal(loraSpec.ttftMs, 68);
  assert.equal(loraSpec.inputPer1M, 0.25);
  assert.equal(loraSpec.outputPer1M, 0.65);

  const spotReplay = await streamPatchCandidate({
    strategy: "surgical",
    modelId: "deepseek-v4p1-flash-1017-us-spot",
    buggyCode: "export const a = 1;",
    replayCandidate: {
      rationale: "Spot replay",
      patchedCode: "export const a = 2;\nexport function run() { return a + 1; }"
    },
    executionMode: "replay"
  });
  assert.equal(spotReplay.executionMode, "replay");
  assert.ok(spotReplay.tokPerSec >= 520 && spotReplay.tokPerSec <= 640);
  assert.ok(spotReplay.ttftMs >= 90);

  const capturedModels = [];
  let nextErrorStatus = null;

  const mockFw = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    capturedModels.push(body.model);

    if (nextErrorStatus) {
      const status = nextErrorStatus;
      nextErrorStatus = null;
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: `Simulated Spot preemption ${status}` } }));
      return;
    }

    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const payload = JSON.stringify({
      rationale: "Recovered live candidate",
      patchedCode: "export const recovered = true;"
    });
    res.write(
      `data: ${JSON.stringify({
        choices: [{ delta: { content: payload } }],
        usage: { prompt_tokens: 150, completion_tokens: 45 }
      })}\n\n`
    );
    res.write("data: [DONE]\n\n");
    res.end();
  });

  await new Promise((resolve) => mockFw.listen(0, "127.0.0.1", resolve));
  const { port } = mockFw.address();
  const baseUrl = `http://127.0.0.1:${port}/inference/v1`;

  try {
    // 1. HTTP 503 on Spot router triggers one automatic retry on Ultra-fast
    nextErrorStatus = 503;
    const patchRes = await streamPatchCandidate({
      strategy: "surgical",
      modelId: "deepseek-v4p1-flash-1017-us-spot",
      buggyCode: "export const recovered = false;",
      apiKey: "fw_test_spot",
      baseUrl,
      executionMode: "live"
    });
    assert.equal(patchRes.executionMode, "live");
    assert.equal(patchRes.preemptionFallback, true);
    assert.equal(patchRes.preemptedFromModel, "deepseek-v4p1-flash-1017-us-spot");
    assert.equal(patchRes.modelId, "deepseek-v4p1-flash-1017-ultrafast");
    assert.deepEqual(capturedModels.slice(0, 2), [
      "accounts/fireworks/routers/deepseek-v4p1-flash-1017-us-spot",
      "accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast"
    ]);

    // 2. HTTP 429 on Round-2 CEGIS Spot router also triggers automatic fallback
    nextErrorStatus = 429;
    const repairRes = await streamCegisRepair({
      buggyCode: "export const x = 1;",
      failingCode: "export const x = 2;",
      counterexampleDiagnostic: "Failed",
      modelId: "deepseek-v4p1-flash-1017-us-spot",
      apiKey: "fw_test_spot",
      baseUrl,
      executionMode: "live"
    });
    assert.equal(repairRes.executionMode, "live");
    assert.equal(repairRes.preemptionFallback, true);
    assert.equal(repairRes.modelId, "deepseek-v4p1-flash-1017-ultrafast");

    // 3. Live Serverless LoRA forwards exact accounts/{acct}/models/{lora} model ID
    const loraLive = await streamPatchCandidate({
      strategy: "surgical",
      modelId: loraId,
      buggyCode: "export const recovered = false;",
      apiKey: "fw_test_lora",
      baseUrl,
      executionMode: "live"
    });
    assert.equal(loraLive.executionMode, "live");
    assert.equal(loraLive.preemptionFallback, false);
    assert.equal(loraLive.modelId, loraId);
    assert.equal(loraLive.apiModel, loraId);
    assert.equal(capturedModels[capturedModels.length - 1], loraId);
  } finally {
    await new Promise((resolve) => mockFw.close(resolve));
  }
});

test("HTTP /api/nexus/route, /api/race, /v1/models, /v1/chat/completions, and /v1/messages support cegis-spot and LoRA", async () => {
  const { server, baseUrl } = await startTestServer();
  const loraId = "accounts/acme/models/cwe-repair-lora";
  const sqlFilter = getScenarioById("sql-null-filter");

  try {
    // 1. /v1/models exposes flashpoint/cegis-spot and *-us-spot routers
    const modelsRes = await fetch(`${baseUrl}/v1/models`);
    assert.equal(modelsRes.status, 200);
    const modelsBody = await modelsRes.json();
    assert.ok(modelsBody.data.some((m) => m.id === "flashpoint/cegis-spot"));
    assert.ok(modelsBody.data.some((m) => m.id === "deepseek-v4p1-flash-1017-us-spot"));

    // 2. /api/nexus/route with servingTier: "spot" and loraModel on sql-null-filter
    const routeRes = await fetch(`${baseUrl}/api/nexus/route`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        buggyCode: sqlFilter.buggyCode,
        baselineTests: sqlFilter.baselineTests,
        stackTrace: sqlFilter.stackTrace,
        routingMode: "open-weight",
        servingTier: "spot",
        loraModel: loraId
      })
    });
    assert.equal(routeRes.status, 200);
    const routeJson = await routeRes.json();
    assert.equal(routeJson.servingTier, "spot");
    assert.equal(routeJson.lanes.surgical.modelId, loraId);
    assert.equal(routeJson.lanes.hardened.modelId, "kimi-k3p1-pro-us-spot");
    assert.equal(routeJson.nexusDecision.securitySignalDetected, true);
    assert.match(routeJson.nexusDecision.securityAdvisory, /cwe-repair-lora/);

    // 3. /api/race forwards servingTier & loraModel
    const raceRes = await fetch(`${baseUrl}/api/race`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenarioId: "sql-null-filter",
        routingMode: "open-weight",
        servingTier: "spot",
        loraModel: loraId,
        executionMode: "replay"
      })
    });
    assert.equal(raceRes.status, 200);
    const raceEvents = parseSseText(await raceRes.text());
    const complete = raceEvents.find((e) => e.event === "complete")?.data;
    assert.ok(complete);
    assert.equal(complete.servingTier, "spot");
    assert.equal(complete.loraAdapter, loraId);
    assert.equal(complete.winner.passedAll, true);

    // 4. POST /v1/chat/completions with model: "flashpoint/cegis-spot"
    const oaiRes = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer demo-replay"
      },
      body: JSON.stringify({
        model: "flashpoint/cegis-spot",
        messages: [{ role: "user", content: "Fix sql-null-filter via Spot CI." }]
      })
    });
    assert.equal(oaiRes.status, 200);
    assert.equal(oaiRes.headers.get("x-flashpoint-serving-tier"), "spot");
    assert.match(
      oaiRes.headers.get("access-control-expose-headers") || "",
      /x-flashpoint-serving-tier/
    );
    const oaiJson = await oaiRes.json();
    assert.equal(oaiJson.flashpoint.servingTier, "spot");
    assert.match(oaiJson.flashpoint.winnerModel, /-us-spot$/);

    // 5. POST /v1/messages with model: "flashpoint/cegis-spot" and loraModel
    const antRes = await fetch(`${baseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "anthropic-version": "2023-06-01",
        "x-api-key": "demo-replay"
      },
      body: JSON.stringify({
        model: "flashpoint/cegis-spot",
        loraModel: loraId,
        max_tokens: 1024,
        messages: [{ role: "user", content: "Verify sql-null-filter" }]
      })
    });
    assert.equal(antRes.status, 200);
    assert.equal(antRes.headers.get("x-flashpoint-serving-tier"), "spot");
    assert.equal(antRes.headers.get("x-flashpoint-lora-adapter"), loraId);
    const antJson = await antRes.json();
    assert.equal(antJson.flashpoint.servingTier, "spot");
    assert.equal(antJson.flashpoint.loraAdapter, loraId);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

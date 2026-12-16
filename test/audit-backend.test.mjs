import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { createVerificationAttestation } from "../src/nexus/attestation.mjs";
import { parseCandidatePayload, streamPatchCandidate } from "../src/nexus/client.mjs";
import { generateNexusConfigs } from "../src/nexus/exporter.mjs";
import { generateHeuristicRepairs, synthesizeOfflineCandidates } from "../src/sandbox/synthesizer.mjs";
import * as verifier from "../src/sandbox/verifier.mjs";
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

test("POST /api/race with scenarioId + modified buggyCode routes to synthesizer instead of canned scenario replay", async () => {
  const { server, baseUrl } = await startTestServer();
  const webhook = getScenarioById("webhook-idempotency");
  assert.ok(webhook);

  const modifiedCode = `// custom-edited-marker\n${webhook.candidates.hardened.patchedCode.replace(
    "if (store.has(event.id))",
    "if (false && store.has(event.id))"
  )}`;

  try {
    const res = await fetch(`${baseUrl}/api/race`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenarioId: "webhook-idempotency",
        buggyCode: modifiedCode,
        baselineTests: webhook.baselineTests,
        routingMode: "open-weight",
        executionMode: "replay"
      })
    });
    assert.equal(res.status, 200);
    const events = parseSseText(await res.text());
    const complete = events.find((e) => e.event === "complete")?.data;
    assert.ok(complete);
    assert.equal(complete.scenarioId, "webhook-idempotency-modified");
    assert.equal(complete.winner.passedAll, true);
    assert.match(complete.winner.patchedCode, /custom-edited-marker/);
    assert.doesNotMatch(complete.winner.patchedCode, /false &&/);
    assert.equal(complete.attestation.scenarioId, "webhook-idempotency-modified");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("POST /v1/chat/completions and /v1/messages keep unmodified built-in scenario at 5/5 (2 rounds) and bypass canned replay when modified", async () => {
  const { server, baseUrl } = await startTestServer();
  const webhook = getScenarioById("webhook-idempotency");
  assert.ok(webhook);

  try {
    // 1. Unmodified scenarioId + buggyCode + baselineTests on /v1/chat/completions
    const oaiUnmodified = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer demo-replay"
      },
      body: JSON.stringify({
        model: "flashpoint/cegis-ultrafast",
        messages: [{ role: "user", content: "Verify webhook-idempotency" }],
        flashpoint: {
          scenarioId: "webhook-idempotency",
          buggyCode: webhook.buggyCode,
          baselineTests: webhook.baselineTests
        }
      })
    });
    assert.equal(oaiUnmodified.status, 200);
    assert.equal(oaiUnmodified.headers.get("x-flashpoint-cegis-rounds"), "2");
    assert.equal(oaiUnmodified.headers.get("x-flashpoint-tests-passed"), "5/5");
    const oaiBody = await oaiUnmodified.json();
    assert.equal(oaiBody.flashpoint.scenarioId, "webhook-idempotency");

    // 2. Unmodified scenarioId + buggyCode + baselineTests on /v1/messages
    const antUnmodified = await fetch(`${baseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "anthropic-version": "2023-06-01",
        "x-api-key": "demo-replay"
      },
      body: JSON.stringify({
        model: "flashpoint/cegis-ultrafast",
        max_tokens: 1024,
        messages: [{ role: "user", content: "Verify webhook-idempotency" }],
        flashpoint: {
          scenarioId: "webhook-idempotency",
          buggyCode: webhook.buggyCode,
          baselineTests: webhook.baselineTests
        }
      })
    });
    assert.equal(antUnmodified.status, 200);
    assert.equal(antUnmodified.headers.get("x-flashpoint-cegis-rounds"), "2");
    assert.equal(antUnmodified.headers.get("x-flashpoint-tests-passed"), "5/5");
    const antBody = await antUnmodified.json();
    assert.equal(antBody.flashpoint.scenarioId, "webhook-idempotency");

    // 3. Modified buggyCode with scenarioId: "webhook-idempotency" routes away from canned candidates
    const modifiedCode = `// gateway-modified-marker\n${webhook.candidates.hardened.patchedCode.replace(
      "if (store.has(event.id))",
      "if (false && store.has(event.id))"
    )}`;
    const oaiModified = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer demo-replay"
      },
      body: JSON.stringify({
        model: "flashpoint/cegis-ultrafast",
        messages: [{ role: "user", content: "Verify modified webhook-idempotency" }],
        flashpoint: {
          scenarioId: "webhook-idempotency",
          buggyCode: modifiedCode,
          baselineTests: webhook.baselineTests
        }
      })
    });
    assert.equal(oaiModified.status, 200);
    const modBody = await oaiModified.json();
    assert.equal(modBody.flashpoint.scenarioId, "webhook-idempotency-modified");
    const extractedFromGateway = parseCandidatePayload(modBody.choices[0].message.content);
    assert.match(extractedFromGateway.patchedCode, /gateway-modified-marker/);
    assert.doesNotMatch(extractedFromGateway.patchedCode, /false &&/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("POST /v1/chat/completions forwards body.credentials and flashpoint.baseUrl in live mode", async () => {
  const captured = [];
  const mockFw = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    captured.push({ url: req.url, headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) });
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const payload = JSON.stringify({
      rationale: "Live boundary fix",
      patchedCode: "export function check(x) { return x >= 10; }"
    });
    res.write(
      `data: ${JSON.stringify({
        choices: [{ delta: { content: payload } }],
        usage: { prompt_tokens: 40, completion_tokens: 20 }
      })}\n\n`
    );
    res.write("data: [DONE]\n\n");
    res.end();
  });

  await new Promise((resolve) => mockFw.listen(0, "127.0.0.1", resolve));
  const fwPort = mockFw.address().port;
  const { server, baseUrl } = await startTestServer();

  try {
    const res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "flashpoint/cegis-ultrafast",
        messages: [{ role: "user", content: "Fix boundary" }],
        credentials: { apiKey: "fw_body_cred_test" },
        flashpoint: {
          scenarioId: "custom",
          baseUrl: `http://127.0.0.1:${fwPort}/inference/v1`,
          buggyCode: "export function check(x) { return x > 10; }",
          baselineTests:
            'import test from "node:test"; import assert from "node:assert/strict"; import { check } from "./target.mjs"; test("10", () => assert.equal(check(10), true));'
        }
      })
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-flashpoint-execution-mode"), "live");
    assert.ok(captured.length >= 1);
    assert.equal(captured[0].headers["x-fireworks-api-key"], "fw_body_cred_test");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mockFw.close(resolve));
  }
});

test("POST /api/benchmark emits servingTier, routingMode, and executionMode in scenario_complete and suite_complete", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/api/benchmark`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routingMode: "open-weight",
        servingTier: "spot",
        executionMode: "replay"
      })
    });
    assert.equal(res.status, 200);
    const events = parseSseText(await res.text());
    const scenarioCompletes = events.filter((e) => e.event === "scenario_complete");
    assert.equal(scenarioCompletes.length, 5);
    for (const ev of scenarioCompletes) {
      assert.equal(ev.data.servingTier, "spot");
      assert.equal(ev.data.routingMode, "open-weight");
      assert.equal(ev.data.executionMode, "replay");
    }

    const suiteComplete = events.find((e) => e.event === "suite_complete")?.data;
    assert.ok(suiteComplete);
    assert.equal(suiteComplete.servingTier, "spot");
    assert.equal(suiteComplete.aggregate.servingTier, "spot");
    assert.equal(suiteComplete.aggregate.routingMode, "open-weight");
    assert.equal(suiteComplete.aggregate.executionMode, "replay");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("createVerificationAttestation records Spot & LoRA metadata with distinct bundleSha256", () => {
  const baseParams = {
    scenarioId: "sql-null-filter",
    routingMode: "open-weight",
    executionMode: "replay",
    buggyCode: "export const a = 1;",
    baselineTests: "test('a', () => {});",
    winner: {
      strategy: "surgical",
      modelId: "deepseek-v4p1-flash-1017-ultrafast",
      apiModel: "accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast",
      patchedCode: "export const a = 2;",
      passedAll: true,
      totalTestsPassed: 4,
      totalTestsRun: 4
    }
  };

  const ultraAtt = createVerificationAttestation(baseParams);
  assert.equal(ultraAtt.servingTier, "ultrafast");
  assert.equal(ultraAtt.loraAdapter, null);

  const spotLoraAtt = createVerificationAttestation({
    ...baseParams,
    servingTier: "spot",
    loraAdapter: "accounts/acme/models/cwe-repair-lora"
  });
  assert.equal(spotLoraAtt.servingTier, "spot");
  assert.equal(spotLoraAtt.loraAdapter, "accounts/acme/models/cwe-repair-lora");
  assert.notEqual(spotLoraAtt.digests.bundleSha256, ultraAtt.digests.bundleSha256);
});

test("generateNexusConfigs and POST /api/nexus/config support servingTier: spot and loraModel", async () => {
  const loraId = "accounts/acme/models/cwe-repair-lora";
  const cfg = generateNexusConfigs({
    routingMode: "open-weight",
    servingTier: "spot",
    loraModel: loraId
  });
  assert.equal(cfg.gatewayModel, "flashpoint/cegis-spot");
  assert.equal(cfg.servingTier, "spot");
  assert.equal(cfg.loraAdapter, loraId);
  assert.match(cfg.gatewayCurl, /flashpoint\/cegis-spot/);
  assert.match(cfg.gatewayCurl, /"servingTier": "spot"/);
  assert.match(cfg.gatewayCurl, /accounts\/acme\/models\/cwe-repair-lora/);
  assert.match(cfg.anthropicCurl, /flashpoint\/cegis-spot/);
  assert.match(cfg.anthropicCurl, /"servingTier": "spot"/);
  assert.match(cfg.anthropicCurl, /accounts\/acme\/models\/cwe-repair-lora/);

  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/api/nexus/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routingMode: "open-weight",
        servingTier: "spot",
        loraModel: loraId
      })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.gatewayModel, "flashpoint/cegis-spot");
    assert.match(body.gatewayCurl, /accounts\/acme\/models\/cwe-repair-lora/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("parseCandidatePayload ignores leading diff/patch/text fences and streamLiveCompletion counts reasoning_content for TTFT", async () => {
  const parsed = parseCandidatePayload(
    [
      "Here is the unified diff:",
      "```diff",
      "-if (x > 10)",
      "+if (x >= 10)",
      "```",
      "```patch",
      "@@ -1 +1 @@",
      "```",
      "```js",
      "export function check(x) { return x >= 10; }",
      "```"
    ].join("\n")
  );
  assert.equal(parsed.patchedCode, "export function check(x) { return x >= 10; }");
  assert.doesNotMatch(parsed.patchedCode, /^-/);

  const mockFw = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(
      `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "Thinking about boundary..." } }] })}\n\n`
    );
    setTimeout(() => {
      const payload = JSON.stringify({
        rationale: "Fixed",
        patchedCode: "export const ok = true;"
      });
      res.write(
        `data: ${JSON.stringify({
          choices: [{ delta: { content: payload } }],
          usage: { prompt_tokens: 30, completion_tokens: 15 }
        })}\n\n`
      );
      res.write("data: [DONE]\n\n");
      res.end();
    }, 60);
  });
  await new Promise((resolve) => mockFw.listen(0, "127.0.0.1", resolve));
  const { port } = mockFw.address();

  try {
    const res = await streamPatchCandidate({
      strategy: "surgical",
      modelId: "deepseek-v4p1-flash-1017-ultrafast",
      buggyCode: "export const ok = false;",
      apiKey: "fw_reasoning_test",
      baseUrl: `http://127.0.0.1:${port}/inference/v1`,
      executionMode: "live"
    });
    assert.equal(res.executionMode, "live");
    assert.equal(res.patchedCode, "export const ok = true;");
    assert.ok(res.ttftMs < res.elapsedMs, `Expected TTFT (${res.ttftMs}ms) < total (${res.elapsedMs}ms)`);
  } finally {
    await new Promise((resolve) => mockFw.close(resolve));
  }
});

test("synthesizeOfflineCandidates finds a repair located past index 16 in a multi-operator module", async () => {
  // Generate a module with 18 unrelated `>` comparisons before the actual broken `<` / `>` boundary
  const dummyFns = Array.from({ length: 18 }, (_, i) => `export function helper${i}(v) { return v > ${i}; }`).join(
    "\n"
  );
  const buggyCode = `${dummyFns}\nexport function targetCheck(x) {\n  return x > 100;\n}\n`;
  const baselineTests = [
    'import test from "node:test";',
    'import assert from "node:assert/strict";',
    'import { targetCheck } from "./target.mjs";',
    'test("accepts 100", () => { assert.equal(targetCheck(100), true); });',
    'test("rejects 99", () => { assert.equal(targetCheck(99), false); });'
  ].join("\n");

  const repairs = generateHeuristicRepairs(buggyCode);
  const targetIndex = repairs.findIndex((r) => r.patchedCode.includes("return x >= 100;"));
  assert.ok(targetIndex >= 18, `Expected repair past index 16, got index ${targetIndex}`);

  const result = await synthesizeOfflineCandidates({
    buggyCode,
    baselineTests,
    verifier
  });
  assert.equal(result.matchedRepair, true);
  assert.match(result.candidates.surgical.patchedCode, /return x >= 100;/);
});

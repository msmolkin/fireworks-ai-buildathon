import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";

import { createVerificationAttestation } from "../src/nexus/attestation.mjs";
import { createAppServer } from "../src/server.mjs";

function sha256Hex(value) {
  return crypto.createHash("sha256").update(String(value ?? ""), "utf8").digest("hex");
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

async function startTestServer() {
  const server = createAppServer({ port: 0 });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

test("createVerificationAttestation produces deterministic SHA-256 digests and schema metadata", () => {
  const buggyCode = "export const x = 1;";
  const baselineTests = "test('x', () => {});";
  const patchedCode = "export const x = 2;";

  const att = createVerificationAttestation({
    scenarioId: "webhook-idempotency",
    routingMode: "open-weight",
    executionMode: "replay",
    buggyCode,
    baselineTests,
    winner: {
      strategy: "cegis_repair",
      modelId: "deepseek-v4p1-flash-1017-ultrafast",
      apiModel: "accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast",
      patchedCode,
      passedAll: true,
      totalTestsPassed: 6,
      totalTestsRun: 6
    },
    cegisRoundsUsed: 2,
    counterexamplesCaught: 2,
    summaryMetrics: { wallMs: 120, peakTokPerSec: 980 }
  });

  assert.equal(att.schemaVersion, "1.0");
  assert.match(att.attestationId, /^fp_att_[0-9a-f]{16}$/);
  assert.equal(att.verified, true);
  assert.equal(att.cegisRoundsUsed, 2);
  assert.equal(att.counterexamplesCaught, 2);
  assert.equal(att.winner.strategy, "cegis_repair");
  assert.equal(att.winner.testsPassed, 6);
  assert.equal(att.winner.testsRun, 6);
  assert.equal(att.digests.buggyCodeSha256, sha256Hex(buggyCode));
  assert.equal(att.digests.baselineTestsSha256, sha256Hex(baselineTests));
  assert.equal(att.digests.verifiedPatchSha256, sha256Hex(patchedCode));
  assert.match(att.digests.bundleSha256, /^[0-9a-f]{64}$/);
  assert.equal(att.attestationId, `fp_att_${att.digests.bundleSha256.slice(0, 16)}`);

  const att2 = createVerificationAttestation({
    scenarioId: "webhook-idempotency",
    routingMode: "open-weight",
    executionMode: "replay",
    buggyCode,
    baselineTests,
    winner: {
      strategy: "cegis_repair",
      modelId: "deepseek-v4p1-flash-1017-ultrafast",
      apiModel: "accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast",
      repairedCode: patchedCode,
      passedAll: true,
      totalTestsPassed: 6,
      totalTestsRun: 6
    },
    cegisRoundsUsed: 2,
    counterexamplesCaught: 2,
    summaryMetrics: { wallMs: 120, peakTokPerSec: 980 }
  });
  assert.equal(att2.digests.bundleSha256, att.digests.bundleSha256);

  const failedAtt = createVerificationAttestation({ winner: null });
  assert.equal(failedAtt.verified, false);
  assert.equal(failedAtt.winner.strategy, null);
});

test("POST /v1/messages supports non-streaming JSON, Anthropic SSE streaming, and x-flashpoint-attestation-sha256", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // 1. Non-streaming JSON with array content blocks and x-api-key: demo-replay
    const res = await fetch(`${baseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "anthropic-version": "2023-06-01",
        "x-api-key": "demo-replay"
      },
      body: JSON.stringify({
        model: "flashpoint/nexus-auto",
        max_tokens: 1024,
        system: "Return verified patch.",
        messages: [
          {
            role: "user",
            content: [{ type: "text", text: "Verify webhook-idempotency via 2-round CEGIS." }]
          }
        ]
      })
    });

    assert.equal(res.status, 200);
    const shaHeader = res.headers.get("x-flashpoint-attestation-sha256");
    assert.match(shaHeader || "", /^[0-9a-f]{64}$/);
    assert.match(
      res.headers.get("access-control-expose-headers") || "",
      /x-flashpoint-attestation-sha256/
    );
    assert.equal(res.headers.get("x-flashpoint-execution-mode"), "replay");

    const body = await res.json();
    assert.match(body.id, /^msg_flashpoint_/);
    assert.equal(body.type, "message");
    assert.equal(body.role, "assistant");
    assert.equal(body.model, "flashpoint/nexus-auto");
    assert.equal(body.stop_reason, "end_turn");
    assert.equal(body.stop_sequence, null);
    assert.equal(body.content[0].type, "text");
    assert.match(body.content[0].text, /Verified patch selected/);
    assert.ok(body.usage.input_tokens > 0);
    assert.ok(body.usage.output_tokens > 0);
    assert.equal(body.flashpoint.routingMode, "nexus-auto");
    assert.equal(body.flashpoint.attestation.digests.bundleSha256, shaHeader);

    // 2. Streaming Anthropic SSE frames
    const streamRes = await fetch(`${baseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "anthropic-version": "2023-06-01",
        "x-api-key": "demo-replay"
      },
      body: JSON.stringify({
        model: "flashpoint/cegis-ultrafast",
        max_tokens: 1024,
        stream: true,
        messages: [{ role: "user", content: "Verify webhook-idempotency" }]
      })
    });

    assert.equal(streamRes.status, 200);
    assert.match(streamRes.headers.get("content-type") || "", /text\/event-stream/);
    assert.match(streamRes.headers.get("x-flashpoint-attestation-sha256") || "", /^[0-9a-f]{64}$/);

    const sseText = await streamRes.text();
    const events = parseSseText(sseText);
    const eventNames = events.map((e) => e.event);

    assert.equal(eventNames[0], "message_start");
    assert.equal(eventNames[1], "content_block_start");
    assert.ok(eventNames.includes("content_block_delta"));
    assert.ok(eventNames.includes("content_block_stop"));
    assert.ok(eventNames.includes("message_delta"));
    assert.equal(eventNames[eventNames.length - 1], "message_stop");

    const reassembled = events
      .filter((e) => e.event === "content_block_delta")
      .map((e) => e.data?.delta?.text || "")
      .join("");
    assert.match(reassembled, /Verified patch selected/);
    assert.match(reassembled, /Unified Diff/);

    // 3. Also verify /v1/chat/completions exposes x-flashpoint-attestation-sha256 & attestation
    const oaiRes = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer demo-replay"
      },
      body: JSON.stringify({
        model: "flashpoint/cegis-ultrafast",
        messages: [{ role: "user", content: "Verify webhook-idempotency" }]
      })
    });
    assert.equal(oaiRes.status, 200);
    const oaiSha = oaiRes.headers.get("x-flashpoint-attestation-sha256");
    assert.match(oaiSha || "", /^[0-9a-f]{64}$/);
    const oaiJson = await oaiRes.json();
    assert.equal(oaiJson.flashpoint.attestation.digests.bundleSha256, oaiSha);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("POST /api/benchmark streams 5-scenario SSE fleet sweep with aggregate summary and attestations", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const res = await fetch(`${baseUrl}/api/benchmark`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routingMode: "open-weight",
        executionMode: "replay"
      })
    });

    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") || "", /text\/event-stream/);

    const sseText = await res.text();
    const events = parseSseText(sseText);
    const eventNames = events.map((e) => e.event);

    assert.equal(eventNames[0], "suite_start");
    assert.equal(eventNames[eventNames.length - 1], "suite_complete");

    const suiteStart = events[0].data;
    assert.equal(suiteStart.totalScenarios, 5);
    assert.equal(suiteStart.routingMode, "open-weight");
    assert.equal(suiteStart.executionMode, "replay");

    const starts = events.filter((e) => e.event === "scenario_start");
    const completes = events.filter((e) => e.event === "scenario_complete");
    assert.equal(starts.length, 5);
    assert.equal(completes.length, 5);

    for (const item of completes) {
      assert.ok(item.data.scenarioId);
      assert.equal(item.data.passedAll, true);
      assert.ok(item.data.testsPassed > 0);
      assert.equal(item.data.testsPassed, item.data.testsRun);
      assert.ok(item.data.speedupFactor > 1);
      assert.ok(item.data.costSavedPct > 0);
      assert.match(item.data.attestationSha256, /^[0-9a-f]{64}$/);
    }

    const suiteComplete = events[events.length - 1].data;
    assert.equal(suiteComplete.results.length, 5);
    assert.equal(suiteComplete.aggregate.totalScenarios, 5);
    assert.equal(suiteComplete.aggregate.passedScenarios, 5);
    assert.ok(suiteComplete.aggregate.speedupFactor > 1);
    assert.ok(suiteComplete.aggregate.costSavedPct > 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("POST /api/race repairs custom boundary bug offline via synthesizeOfflineCandidates and emits attestation", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const buggyCode = [
      "export function calculateTierDiscount(subtotal) {",
      "  if (subtotal > 100) return Math.round(subtotal * 0.15);",
      "  return 0;",
      "}"
    ].join("\n");
    const baselineTests = [
      'import test from "node:test";',
      'import assert from "node:assert/strict";',
      'import { calculateTierDiscount } from "./target.mjs";',
      'test("exact $100 threshold gets 15% discount", () => {',
      "  assert.equal(calculateTierDiscount(100), 15);",
      "});",
      'test("below $100 gets 0", () => {',
      "  assert.equal(calculateTierDiscount(80), 0);",
      "});"
    ].join("\n");

    const res = await fetch(`${baseUrl}/api/race`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        buggyCode,
        baselineTests,
        routingMode: "open-weight",
        executionMode: "replay"
      })
    });
    assert.equal(res.status, 200);
    const events = parseSseText(await res.text());
    const complete = events.find((e) => e.event === "complete")?.data;
    assert.ok(complete);
    assert.equal(complete.winner.passedAll, true);
    assert.match(complete.winner.patchedCode, /subtotal >= 100/);
    assert.match(complete.winner.diff.unifiedDiff, /\+  if \(subtotal >= 100\)/);
    assert.equal(complete.attestation.verified, true);
    assert.match(complete.attestation.digests.bundleSha256, /^[0-9a-f]{64}$/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

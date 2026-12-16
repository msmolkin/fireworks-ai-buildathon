import assert from "node:assert/strict";
import test from "node:test";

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
  const blocks = raw.replace(/\r\n/g, "\n").split(/\n\n+/);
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

test("POST /api/race preserves scenario baselineTests when scenarioId + modified buggyCode are sent without baselineTests", async () => {
  const { server, baseUrl } = await startTestServer();
  const sse = getScenarioById("sse-chunk-parser");
  assert.ok(sse);

  const clearlyBroken = "export function parseSseChunks() { return []; }\n";

  try {
    const res = await fetch(`${baseUrl}/api/race`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenarioId: "sse-chunk-parser",
        buggyCode: clearlyBroken,
        routingMode: "open-weight",
        executionMode: "replay"
      })
    });
    assert.equal(res.status, 200);
    const events = parseSseText(await res.text());
    const complete = events.find((e) => e.event === "complete")?.data;
    assert.ok(complete);
    assert.equal(complete.scenarioId, "sse-chunk-parser-modified");
    assert.equal(
      complete.baseline.passed,
      false,
      "Baseline must run scenario baselineTests and fail on broken buggyCode instead of passing empty tests"
    );
    assert.equal(
      complete.winner.passedAll,
      false,
      "Unrepaired broken buggyCode must not pass verification against scenario baselineTests"
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("POST /v1/chat/completions and /v1/messages preserve scenario baselineTests when flashpoint.buggyCode is modified without flashpoint.baselineTests", async () => {
  const { server, baseUrl } = await startTestServer();
  const clearlyBroken = "export function parseSseChunks() { return []; }\n";

  try {
    const oaiRes = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer demo-replay"
      },
      body: JSON.stringify({
        model: "flashpoint/cegis-ultrafast",
        messages: [{ role: "user", content: "Fix sse-chunk-parser" }],
        flashpoint: {
          scenarioId: "sse-chunk-parser",
          buggyCode: clearlyBroken
        }
      })
    });
    assert.equal(oaiRes.status, 200);
    const oaiBody = await oaiRes.json();
    assert.equal(oaiBody.flashpoint.scenarioId, "sse-chunk-parser-modified");
    assert.equal(
      oaiBody.flashpoint.attestation.verified,
      false,
      "OpenAI /v1 gateway must not mark unrepaired broken code as verified when baselineTests is omitted"
    );

    const antRes = await fetch(`${baseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "anthropic-version": "2023-06-01",
        "x-api-key": "demo-replay"
      },
      body: JSON.stringify({
        model: "flashpoint/cegis-ultrafast",
        max_tokens: 1024,
        messages: [{ role: "user", content: "Fix sse-chunk-parser" }],
        flashpoint: {
          scenarioId: "sse-chunk-parser",
          buggyCode: clearlyBroken
        }
      })
    });
    assert.equal(antRes.status, 200);
    const antBody = await antRes.json();
    assert.equal(antBody.flashpoint.scenarioId, "sse-chunk-parser-modified");
    assert.equal(
      antBody.flashpoint.attestation.verified,
      false,
      "Anthropic /v1 gateway must not mark unrepaired broken code as verified when baselineTests is omitted"
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

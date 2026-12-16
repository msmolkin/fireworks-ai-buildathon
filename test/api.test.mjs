import test from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../src/server.mjs";

async function startTestServer() {
  const server = createAppServer({ port: 0 });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return { server, baseUrl };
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

test("unmocked HTTP E2E: health, scenarios, sandbox run, live fault mutator, SSE CEGIS race, and /v1 gateway", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // 1. Health & scenarios
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.service, "flashpoint-nexus");

    const scenRes = await fetch(`${baseUrl}/api/scenarios`);
    assert.equal(scenRes.status, 200);
    const { scenarios } = await scenRes.json();
    assert.equal(scenarios.length, 5);

    const singleRes = await fetch(`${baseUrl}/api/scenarios/webhook-idempotency`);
    assert.equal(singleRes.status, 200);
    const { scenario } = await singleRes.json();
    assert.equal(scenario.id, "webhook-idempotency");

    // 2. Sandbox baseline run reproduces failure
    const baseRunRes = await fetch(`${baseUrl}/api/sandbox/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: scenario.buggyCode, testCode: scenario.baselineTests })
    });
    assert.equal(baseRunRes.status, 200);
    const baseRun = await baseRunRes.json();
    assert.equal(baseRun.passed, false);

    // 3. Live fault mutator injects fault into clean code and breaks baseline tests
    const rlRes = await fetch(`${baseUrl}/api/scenarios/rate-limiter-drift`);
    assert.equal(rlRes.status, 200);
    const { scenario: rateLimiter } = await rlRes.json();
    assert.ok(rateLimiter?.candidates?.hardened?.patchedCode);
    const mutRes = await fetch(`${baseUrl}/api/sandbox/mutate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: rateLimiter.candidates.hardened.patchedCode,
        testCode: rateLimiter.baselineTests
      })
    });
    assert.equal(mutRes.status, 200);
    const mut = await mutRes.json();
    assert.equal(mut.mutated, true);
    assert.equal(mut.baselineResult.passed, false);

    // 4. Full SSE 2-Round CEGIS Race
    const raceRes = await fetch(`${baseUrl}/api/race`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenarioId: "webhook-idempotency",
        routingMode: "open-weight",
        executionMode: "replay"
      })
    });
    assert.equal(raceRes.status, 200);
    assert.match(raceRes.headers.get("content-type") || "", /text\/event-stream/);
    const sseText = await raceRes.text();
    const events = parseSseText(sseText);
    const eventNames = events.map((e) => e.event);
    assert.ok(eventNames.includes("route"));
    assert.ok(eventNames.includes("baseline"));
    assert.ok(eventNames.includes("token"));
    assert.ok(eventNames.includes("lane_verified"));
    assert.ok(eventNames.includes("cegis_repair"));
    assert.ok(eventNames.includes("complete"));

    const completeEvent = events.find((e) => e.event === "complete")?.data;
    assert.equal(completeEvent.cegisRoundsUsed, 2);
    assert.equal(completeEvent.winner.passedAll, true);

    // 5. OpenAI-compatible /v1/models and /v1/chat/completions
    const modelsRes = await fetch(`${baseUrl}/v1/models`);
    assert.equal(modelsRes.status, 200);
    const modelsBody = await modelsRes.json();
    assert.ok(modelsBody.data.some((m) => m.id === "flashpoint/cegis-ultrafast"));
    assert.ok(modelsBody.data.some((m) => m.id === "flashpoint/nexus-auto"));

    const v1Res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "flashpoint/nexus-auto",
        messages: [{ role: "user", content: "Fix rate-limiter-drift and verify." }],
        flashpoint: { executionMode: "replay" }
      })
    });
    assert.equal(v1Res.status, 200);
    assert.equal(v1Res.headers.get("x-flashpoint-cegis-rounds"), "2");
    assert.equal(v1Res.headers.get("x-flashpoint-tests-passed"), "5/5");
    const v1Body = await v1Res.json();
    assert.equal(v1Body.object, "chat.completion");
    assert.equal(v1Body.flashpoint.routingMode, "nexus-auto");
    assert.match(v1Body.choices[0].message.content, /Verified patch selected/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

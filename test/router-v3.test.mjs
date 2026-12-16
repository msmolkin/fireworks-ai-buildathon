import assert from "node:assert/strict";
import test from "node:test";

import {
  NEXUS_AUTO_ESCALATION_THRESHOLD,
  routeIncident
} from "../src/nexus/router.mjs";
import { getScenarioById } from "../src/scenarios/index.mjs";
import { createAppServer } from "../src/server.mjs";

async function startTestServer() {
  const server = createAppServer({ port: 0 });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

test("NEXUS_AUTO_ESCALATION_THRESHOLD and routeIncident compute nexusDecision across open-weight and nexus-auto", () => {
  assert.equal(NEXUS_AUTO_ESCALATION_THRESHOLD, 70);

  const webhook = getScenarioById("webhook-idempotency");
  const sqlFilter = getScenarioById("sql-null-filter");
  assert.ok(webhook && sqlFilter);

  const openWeight = routeIncident({
    buggyCode: webhook.buggyCode,
    baselineTests: webhook.baselineTests,
    stackTrace: webhook.stackTrace,
    routingMode: "open-weight"
  });
  assert.equal(openWeight.nexusDecision.threshold, 70);
  assert.equal(openWeight.nexusDecision.escalatedToFrontier, false);
  assert.equal(openWeight.nexusDecision.openWeightTokenSharePct, 100);
  assert.equal(
    openWeight.nexusDecision.autoResolutionLabel,
    "Pinned 100% open-weight (zero closed-model calls)"
  );
  assert.equal(
    openWeight.nexusDecision.estimatedTrackCostUsd,
    openWeight.nexusDecision.estimatedOpenWeightCostUsd
  );
  assert.ok(
    openWeight.nexusDecision.estimatedTrackCostUsd <
      openWeight.nexusDecision.estimatedFrontierCostUsd
  );
  assert.ok(openWeight.nexusDecision.estimatedSavingsPct > 80);

  const autoEscalated = routeIncident({
    buggyCode: webhook.buggyCode,
    baselineTests: webhook.baselineTests,
    stackTrace: webhook.stackTrace,
    routingMode: "nexus-auto"
  });
  assert.ok(autoEscalated.complexity.score >= 70);
  assert.equal(autoEscalated.nexusDecision.threshold, 70);
  assert.equal(autoEscalated.nexusDecision.escalatedToFrontier, true);
  assert.equal(autoEscalated.nexusDecision.openWeightTokenSharePct, 74);
  assert.equal(
    autoEscalated.nexusDecision.autoResolutionLabel,
    'Escalates Lane B via model "auto" (score >= 70 concurrency/rollback risk)'
  );
  assert.ok(
    autoEscalated.nexusDecision.estimatedTrackCostUsd >
      autoEscalated.nexusDecision.estimatedOpenWeightCostUsd
  );
  assert.ok(
    autoEscalated.nexusDecision.estimatedTrackCostUsd <
      autoEscalated.nexusDecision.estimatedFrontierCostUsd
  );
  assert.ok(autoEscalated.nexusDecision.estimatedSavingsPct > 80);

  const autoKeptOpenWeight = routeIncident({
    buggyCode: sqlFilter.buggyCode,
    baselineTests: sqlFilter.baselineTests,
    stackTrace: sqlFilter.stackTrace,
    routingMode: "nexus-auto"
  });
  assert.equal(autoKeptOpenWeight.complexity.score, 64);
  assert.equal(autoKeptOpenWeight.nexusDecision.threshold, 70);
  assert.equal(autoKeptOpenWeight.nexusDecision.escalatedToFrontier, false);
  assert.equal(autoKeptOpenWeight.nexusDecision.openWeightTokenSharePct, 100);
  assert.equal(
    autoKeptOpenWeight.nexusDecision.autoResolutionLabel,
    'Kept 100% open-weight by model "auto" (score < 70 threshold, $0 frontier spend)'
  );
  assert.equal(
    autoKeptOpenWeight.nexusDecision.estimatedTrackCostUsd,
    autoKeptOpenWeight.nexusDecision.estimatedOpenWeightCostUsd
  );
});

test("static assets return Cache-Control: no-cache, must-revalidate", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    for (const assetPath of ["/", "/js/app.mjs", "/css/styles.css"]) {
      const res = await fetch(`${baseUrl}${assetPath}`);
      assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
      assert.equal(
        res.headers.get("cache-control"),
        "no-cache, must-revalidate",
        `Expected Cache-Control header on ${assetPath}`
      );
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("POST /api/nexus/route returns nexusDecision escalation vs open-weight retention", async () => {
  const { server, baseUrl } = await startTestServer();
  const webhook = getScenarioById("webhook-idempotency");
  const sqlFilter = getScenarioById("sql-null-filter");

  try {
    const escalatedRes = await fetch(`${baseUrl}/api/nexus/route`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        buggyCode: webhook.buggyCode,
        baselineTests: webhook.baselineTests,
        stackTrace: webhook.stackTrace,
        routingMode: "nexus-auto"
      })
    });
    assert.equal(escalatedRes.status, 200);
    const escalated = await escalatedRes.json();
    assert.equal(escalated.routingMode, "nexus-auto");
    assert.ok(escalated.complexity.score >= 70);
    assert.equal(escalated.nexusDecision.threshold, 70);
    assert.equal(escalated.nexusDecision.escalatedToFrontier, true);
    assert.equal(escalated.nexusDecision.openWeightTokenSharePct, 74);

    const retainedRes = await fetch(`${baseUrl}/api/nexus/route`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        buggyCode: sqlFilter.buggyCode,
        baselineTests: sqlFilter.baselineTests,
        stackTrace: sqlFilter.stackTrace,
        routingMode: "nexus-auto"
      })
    });
    assert.equal(retainedRes.status, 200);
    const retained = await retainedRes.json();
    assert.equal(retained.routingMode, "nexus-auto");
    assert.equal(retained.complexity.score, 64);
    assert.equal(retained.nexusDecision.escalatedToFrontier, false);
    assert.equal(retained.nexusDecision.openWeightTokenSharePct, 100);

    const pinnedRes = await fetch(`${baseUrl}/api/nexus/route`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        buggyCode: webhook.buggyCode,
        baselineTests: webhook.baselineTests,
        stackTrace: webhook.stackTrace,
        routingMode: "open-weight"
      })
    });
    assert.equal(pinnedRes.status, 200);
    const pinned = await pinnedRes.json();
    assert.equal(pinned.routingMode, "open-weight");
    assert.equal(pinned.nexusDecision.escalatedToFrontier, false);
    assert.equal(pinned.nexusDecision.openWeightTokenSharePct, 100);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

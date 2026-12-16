import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { getEffectiveExecutionMode } from "../public/js/state.mjs";
import { renderLaneMatrix, renderUnifiedDiff } from "../public/js/components.mjs";
import { handleMcpRequest } from "../src/mcp/server.mjs";
import {
  createVerificationAttestation,
  verifyVerificationAttestation
} from "../src/nexus/attestation.mjs";
import { streamCegisRepair, streamPatchCandidate } from "../src/nexus/client.mjs";
import { generateIncidentPostmortem } from "../src/nexus/postmortem.mjs";
import { createAppServer } from "../src/server.mjs";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, "../bin/flashpoint.mjs");

async function startTestAppServer() {
  const server = createAppServer({ port: 0 });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${port}`
  };
}

test("client auto-recovers restricted routers (HTTP 403/404) via live model 'auto' without dropping to replay", async () => {
  const seenModels = [];
  const mockFw = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    seenModels.push(body.model);

    if (body.model !== "auto") {
      const status = body.model.includes("/models/") ? 404 : 403;
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error: { message: `Model ${body.model} unavailable for account (${status})` }
        })
      );
      return;
    }

    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const payload = JSON.stringify({
      rationale: "Recovered via Fireworks Nexus Auto",
      patchedCode: "export const autoRecovered = true;"
    });
    res.write(
      `data: ${JSON.stringify({
        choices: [{ delta: { content: payload } }],
        usage: { prompt_tokens: 140, completion_tokens: 42 }
      })}\n\n`
    );
    res.write("data: [DONE]\n\n");
    res.end();
  });

  await new Promise((resolve) => mockFw.listen(0, "127.0.0.1", resolve));
  const { port } = mockFw.address();
  const baseUrl = `http://127.0.0.1:${port}/inference/v1`;

  try {
    // 1. HTTP 403 on explicit Ultra-fast router retries once on model "auto"
    const patchRes = await streamPatchCandidate({
      strategy: "surgical",
      modelId: "deepseek-v4p1-flash-1017-ultrafast",
      buggyCode: "export const autoRecovered = false;",
      apiKey: "fw_restricted_key",
      baseUrl,
      executionMode: "live"
    });
    assert.equal(patchRes.executionMode, "live");
    assert.equal(patchRes.modelId, "auto");
    assert.equal(patchRes.apiModel, "auto");
    assert.equal(patchRes.autoRouterFallback, true);
    assert.equal(patchRes.autoFallbackFromModel, "deepseek-v4p1-flash-1017-ultrafast");
    assert.equal(patchRes.liveFallback, false);
    assert.equal(patchRes.patchedCode, "export const autoRecovered = true;");

    // 2. HTTP 404 on un-warmed Serverless LoRA adapter retries once on model "auto"
    const loraId = "accounts/acme/models/unwarmed-lora";
    const repairRes = await streamCegisRepair({
      buggyCode: "export const autoRecovered = false;",
      failingCode: "export const autoRecovered = null;",
      counterexampleDiagnostic: "Expected true",
      modelId: loraId,
      apiKey: "fw_restricted_key",
      baseUrl,
      executionMode: "live"
    });
    assert.equal(repairRes.executionMode, "live");
    assert.equal(repairRes.modelId, "auto");
    assert.equal(repairRes.autoRouterFallback, true);
    assert.equal(repairRes.autoFallbackFromModel, loraId);
    assert.deepEqual(seenModels, [
      "accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast",
      "auto",
      loraId,
      "auto"
    ]);
  } finally {
    await new Promise((resolve) => mockFw.close(resolve));
  }
});

test("total live API failure surfaces executionMode 'replay-fallback' and x-flashpoint-fallback-reason", async () => {
  const mockUnauthorized = http.createServer(async (req, res) => {
    for await (const _ of req) {
      // drain
    }
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: { message: "Invalid Fireworks API key" } }));
  });

  await new Promise((resolve) => mockUnauthorized.listen(0, "127.0.0.1", resolve));
  const fwPort = mockUnauthorized.address().port;
  const fwBaseUrl = `http://127.0.0.1:${fwPort}/inference/v1`;

  const { server, baseUrl } = await startTestAppServer();

  try {
    const res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer fw_bad_key_999"
      },
      body: JSON.stringify({
        model: "flashpoint/cegis-ultrafast",
        messages: [{ role: "user", content: "Fix webhook-idempotency" }],
        flashpoint: {
          scenarioId: "webhook-idempotency",
          baseUrl: fwBaseUrl
        }
      })
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-flashpoint-execution-mode"), "replay-fallback");
    assert.match(res.headers.get("x-flashpoint-fallback-reason") || "", /HTTP 401|Invalid Fireworks API key/);

    const body = await res.json();
    assert.equal(body.flashpoint.executionMode, "replay-fallback");
    assert.equal(body.flashpoint.liveFallback, true);
    assert.ok(Array.isArray(body.flashpoint.fallbackReasons));
    assert.ok(body.flashpoint.fallbackReasons.length >= 1);

    // Verify UI state & component rendering helpers handle replay-fallback and autoRouterFallback
    assert.equal(
      getEffectiveExecutionMode({
        executionMode: "auto",
        credentials: { apiKey: "fw_bad_key_999" },
        health: { serverEnvKeyConfigured: false },
        lastRaceExecutionMode: "replay-fallback"
      }),
      "replay-fallback"
    );
    assert.equal(
      getEffectiveExecutionMode({
        executionMode: "auto",
        credentials: { apiKey: "" },
        health: { serverEnvKeyConfigured: false },
        lastRaceExecutionMode: "replay-fallback"
      }),
      "replay"
    );

    const tbodyEl = { innerHTML: "" };
    renderLaneMatrix(
      tbodyEl,
      {
        surgical: {
          label: "Surgical",
          modelId: "auto",
          status: "verified",
          autoRouterFallback: true,
          autoFallbackFromModel: "deepseek-v4p1-flash-1017-ultrafast"
        }
      },
      "surgical",
      { strategy: "surgical", passedAll: true }
    );
    assert.match(tbodyEl.innerHTML, /Nexus Auto recovery/);

    const downloadBtn = { disabled: true };
    const postmortemBtn = { disabled: true };
    renderUnifiedDiff(
      { innerHTML: "" },
      { textContent: "" },
      { disabled: true },
      null,
      downloadBtn,
      body.flashpoint.attestation,
      postmortemBtn,
      true
    );
    assert.equal(downloadBtn.disabled, false);
    assert.equal(postmortemBtn.disabled, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mockUnauthorized.close(resolve));
  }
});

test("verifyVerificationAttestation and POST /api/attestation/verify validate untampered receipts and catch tampering", async () => {
  const buggyCode = "export const limit = 99;";
  const baselineTests = 'import test from "node:test"; test("ok", () => {});';
  const patchedCode = "export const limit = 100;";

  const ultrafastReceipt = createVerificationAttestation({
    scenarioId: "rate-limiter-drift",
    routingMode: "open-weight",
    servingTier: "ultrafast",
    executionMode: "replay",
    buggyCode,
    baselineTests,
    winner: {
      strategy: "cegis_repair",
      modelId: "deepseek-v4p1-flash-1017-ultrafast",
      apiModel: "accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast",
      patchedCode,
      totalTestsPassed: 5,
      totalTestsRun: 5,
      passedAll: true
    },
    cegisRoundsUsed: 2,
    counterexamplesCaught: 1,
    summaryMetrics: { wallMs: 920 }
  });

  const cleanCheck = verifyVerificationAttestation(ultrafastReceipt, {
    buggyCode,
    baselineTests,
    patchedCode
  });
  assert.equal(cleanCheck.valid, true);
  assert.equal(cleanCheck.verifiedPass, true);
  assert.equal(cleanCheck.checks.bundleHashMatches, true);
  assert.equal(cleanCheck.checks.buggyCodeHashMatches, true);
  assert.equal(cleanCheck.checks.baselineTestsHashMatches, true);
  assert.equal(cleanCheck.checks.verifiedPatchHashMatches, true);

  // Spot + LoRA receipt canonical verification
  const spotLoraReceipt = createVerificationAttestation({
    scenarioId: "sql-null-filter",
    routingMode: "nexus-auto",
    servingTier: "spot",
    loraAdapter: "accounts/acme/models/cwe-lora",
    executionMode: "live",
    buggyCode,
    baselineTests,
    winner: {
      strategy: "surgical",
      modelId: "accounts/acme/models/cwe-lora",
      apiModel: "accounts/acme/models/cwe-lora",
      patchedCode,
      totalTestsPassed: 4,
      totalTestsRun: 4,
      passedAll: true
    }
  });
  assert.equal(verifyVerificationAttestation(spotLoraReceipt).valid, true);

  // Tamper with winner test score
  const tamperedReceipt = structuredClone(ultrafastReceipt);
  tamperedReceipt.winner.testsPassed = 999;
  const tamperedCheck = verifyVerificationAttestation(tamperedReceipt);
  assert.equal(tamperedCheck.valid, false);
  assert.equal(tamperedCheck.checks.bundleHashMatches, false);
  assert.ok(tamperedCheck.errors.some((e) => /Bundle SHA-256 mismatch/.test(e)));

  // Mismatched source file hash
  const wrongSourceCheck = verifyVerificationAttestation(ultrafastReceipt, {
    buggyCode: "export const limit = 0;"
  });
  assert.equal(wrongSourceCheck.valid, false);
  assert.equal(wrongSourceCheck.checks.buggyCodeHashMatches, false);

  // HTTP /api/attestation/verify & /api/postmortem endpoints
  const { server, baseUrl } = await startTestAppServer();
  try {
    const okHttp = await fetch(`${baseUrl}/api/attestation/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ attestation: ultrafastReceipt, buggyCode, patchedCode })
    });
    assert.equal(okHttp.status, 200);
    const okJson = await okHttp.json();
    assert.equal(okJson.valid, true);
    assert.equal(okJson.verifiedPass, true);

    const badHttp = await fetch(`${baseUrl}/api/attestation/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ attestation: tamperedReceipt })
    });
    assert.equal(badHttp.status, 200);
    const badJson = await badHttp.json();
    assert.equal(badJson.valid, false);

    const missingHttp = await fetch(`${baseUrl}/api/attestation/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    assert.equal(missingHttp.status, 400);

    const pmHttp = await fetch(`${baseUrl}/api/postmortem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Rate Limiter Drift",
        raceResult: {
          scenarioId: "rate-limiter-drift",
          winner: { strategy: "cegis_repair", modelId: "deepseek-v4p1-flash-1017-ultrafast", passedAll: true, totalTestsPassed: 5, totalTestsRun: 5 },
          summaryMetrics: { wallMs: 920, legacyWallMs: 14800, speedupFactor: 16.1, peakTokPerSec: 1240, costSavedPct: 92 },
          attestation: ultrafastReceipt
        }
      })
    });
    assert.equal(pmHttp.status, 200);
    const pmJson = await pmHttp.json();
    assert.match(pmJson.markdown, /# Flashpoint CEGIS Incident Postmortem: Rate Limiter Drift/);
    assert.match(pmJson.markdown, /flashpoint verify-receipt/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("CLI flashpoint ci --attest --report, flashpoint verify-receipt, and MCP postmortemMarkdown work end-to-end", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "flashpoint-verify-cli-"));
  const receiptPath = path.join(tmpDir, "receipt.json");
  const reportPath = path.join(tmpDir, "postmortem.md");

  try {
    const ciRun = await execFileAsync(process.execPath, [
      CLI_PATH,
      "ci",
      "webhook-idempotency",
      "--replay",
      "--attest",
      receiptPath,
      "--report",
      reportPath,
      "--json"
    ]);
    const ciJson = JSON.parse(ciRun.stdout);
    assert.equal(ciJson.winner.passedAll, true);
    assert.equal(ciJson.reportPath, reportPath);

    const reportMd = await fs.readFile(reportPath, "utf8");
    assert.match(reportMd, /# Flashpoint CEGIS Incident Postmortem:/);
    assert.match(reportMd, /VERIFIED PASS \(100% TAP\)/);
    assert.match(reportMd, /## Round 2 CEGIS Counterexample Recovery/);
    assert.match(reportMd, /## Speculative Lane Matrix/);

    // Verify untampered receipt via CLI
    const verifyOk = await execFileAsync(process.execPath, [
      CLI_PATH,
      "verify-receipt",
      receiptPath,
      "--json"
    ]);
    const verifyJson = JSON.parse(verifyOk.stdout);
    assert.equal(verifyJson.valid, true);
    assert.equal(verifyJson.verifiedPass, true);

    // Tamper receipt on disk and confirm non-zero exit code
    const rawReceipt = JSON.parse(await fs.readFile(receiptPath, "utf8"));
    rawReceipt.cegisRoundsUsed = 99;
    const tamperedPath = path.join(tmpDir, "tampered-receipt.json");
    await fs.writeFile(tamperedPath, JSON.stringify(rawReceipt, null, 2), "utf8");

    await assert.rejects(
      execFileAsync(process.execPath, [CLI_PATH, "verify-receipt", tamperedPath]),
      (err) => {
        assert.equal(err.code, 1);
        assert.match(err.stdout, /INVALID \/ TAMPERED/);
        return true;
      }
    );

    // Confirm MCP flashpoint_cegis_fix includes postmortemMarkdown and verifiable attestation
    const mcpResp = await handleMcpRequest({
      jsonrpc: "2.0",
      id: 42,
      method: "tools/call",
      params: {
        name: "flashpoint_cegis_fix",
        arguments: {
          scenarioId: "webhook-idempotency",
          executionMode: "replay"
        }
      }
    });
    assert.equal(mcpResp.result.isError, false);
    const mcpPayload = JSON.parse(mcpResp.result.content[0].text);
    assert.match(mcpPayload.postmortemMarkdown, /# Flashpoint CEGIS Incident Postmortem/);
    assert.equal(verifyVerificationAttestation(mcpPayload.attestation).valid, true);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

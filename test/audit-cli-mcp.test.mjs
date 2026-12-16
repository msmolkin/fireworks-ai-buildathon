import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { MCP_TOOLS, handleMcpRequest } from "../src/mcp/server.mjs";

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI_PATH = path.join(ROOT_DIR, "bin", "flashpoint.mjs");

const BOUNDARY_BUGGY_CODE = `export function calculateTierDiscount(subtotal) {
  if (subtotal > 100) {
    return { tier: "gold", rate: 0.15, total: Number((subtotal * 0.85).toFixed(2)) };
  }
  return { tier: "standard", rate: 0, total: subtotal };
}
`;

const BOUNDARY_TESTS = `import test from "node:test";
import assert from "node:assert/strict";
import { calculateTierDiscount } from "./target.mjs";

test("applies gold tier above 100", () => {
  const res = calculateTierDiscount(200);
  assert.equal(res.tier, "gold");
  assert.equal(res.total, 170);
});

test("applies gold tier at exact 100 threshold", () => {
  const res = calculateTierDiscount(100);
  assert.equal(res.tier, "gold");
  assert.equal(res.total, 85);
});

test("keeps standard tier below 100", () => {
  const res = calculateTierDiscount(99);
  assert.equal(res.tier, "standard");
  assert.equal(res.total, 99);
});
`;

test("flashpoint fix works offline without FIREWORKS_API_KEY and writes verified fix only with --write", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "flashpoint-audit-fix-"));
  const targetPath = path.join(tmpDir, "pricing.mjs");
  const testPath = path.join(tmpDir, "pricing.test.mjs");

  const envWithoutKey = { ...process.env };
  delete envWithoutKey.FIREWORKS_API_KEY;
  delete envWithoutKey.NODE_TEST_CONTEXT;

  try {
    await fs.writeFile(targetPath, BOUNDARY_BUGGY_CODE, "utf8");
    await fs.writeFile(
      testPath,
      BOUNDARY_TESTS.replace("./target.mjs", "./pricing.mjs"),
      "utf8"
    );

    // Dry-run without --write succeeds offline and does not mutate target file
    const dryRes = await execFileAsync(
      process.execPath,
      [CLI_PATH, "fix", targetPath, testPath, "--json"],
      { cwd: ROOT_DIR, env: envWithoutKey }
    );
    assert.equal(dryRes.stderr, "");
    const dryJson = JSON.parse(dryRes.stdout);
    assert.equal(dryJson.winner.passedAll, true);
    assert.equal(await fs.readFile(targetPath, "utf8"), BOUNDARY_BUGGY_CODE);

    // --write succeeds offline without FIREWORKS_API_KEY and writes verified patch
    const writeRes = await execFileAsync(
      process.execPath,
      [CLI_PATH, "fix", targetPath, testPath, "--mode", "open-weight", "--write"],
      { cwd: ROOT_DIR, env: envWithoutKey }
    );
    assert.equal(writeRes.stderr, "");
    assert.match(writeRes.stdout, /Wrote verified patch/);

    const patchedDisk = await fs.readFile(targetPath, "utf8");
    assert.match(patchedDisk, /subtotal >= 100/);

    // Verify written module passes node:test directly
    const verifyWritten = await execFileAsync(process.execPath, ["--test", testPath], {
      cwd: tmpDir,
      env: envWithoutKey
    });
    assert.equal(verifyWritten.stderr, "");

    // Unfixable code with --write must fail and preserve original source
    const unfixableCode = `export function broken() { return 42; }\n`;
    const unfixableTests = `import test from "node:test";
import assert from "node:assert/strict";
import { broken } from "./broken.mjs";
test("expects 99", () => { assert.equal(broken(), 99); });
`;
    const brokenPath = path.join(tmpDir, "broken.mjs");
    const brokenTestPath = path.join(tmpDir, "broken.test.mjs");
    await fs.writeFile(brokenPath, unfixableCode, "utf8");
    await fs.writeFile(brokenTestPath, unfixableTests, "utf8");

    await assert.rejects(
      execFileAsync(
        process.execPath,
        [CLI_PATH, "fix", brokenPath, brokenTestPath, "--write"],
        { cwd: ROOT_DIR, env: envWithoutKey }
      ),
      (err) => {
        assert.notEqual(err.code, 0);
        assert.match(err.stderr, /Refusing to write patch/);
        return true;
      }
    );
    assert.equal(await fs.readFile(brokenPath, "utf8"), unfixableCode);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("flashpoint ci --tier spot --lora --attest writes receipt with servingTier spot and loraAdapter", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "flashpoint-audit-ci-"));
  const receiptPath = path.join(tmpDir, "spot-attestation.json");
  const loraId = "accounts/acme/models/sec-lora-v1";

  try {
    const { stdout, stderr } = await execFileAsync(
      process.execPath,
      [
        CLI_PATH,
        "ci",
        "webhook-idempotency",
        "--tier",
        "spot",
        "--lora",
        loraId,
        "--replay",
        "--attest",
        receiptPath,
        "--json"
      ],
      { cwd: ROOT_DIR }
    );
    assert.equal(stderr, "");
    const payload = JSON.parse(stdout);
    assert.equal(payload.servingTier, "spot");
    assert.equal(payload.loraModel, loraId);
    assert.equal(payload.attestation.servingTier, "spot");
    assert.equal(payload.attestation.loraAdapter, loraId);
    assert.match(payload.attestation.digests.bundleSha256, /^[a-f0-9]{64}$/);

    const savedReceipt = JSON.parse(await fs.readFile(receiptPath, "utf8"));
    assert.equal(savedReceipt.servingTier, "spot");
    assert.equal(savedReceipt.loraAdapter, loraId);
    assert.equal(savedReceipt.verified, true);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("flashpoint nexus-config --tier spot --lora outputs flashpoint/cegis-spot in curls and help documents flags", async () => {
  const helpRes = await execFileAsync(process.execPath, [CLI_PATH, "--help"], { cwd: ROOT_DIR });
  assert.match(helpRes.stdout, /nexus-config.*--tier ultrafast\|spot.*--lora/);

  const loraId = "accounts/acme/models/sec-lora-v1";
  const cfgRes = await execFileAsync(
    process.execPath,
    [CLI_PATH, "nexus-config", "--tier", "spot", "--lora", loraId, "--json"],
    { cwd: ROOT_DIR }
  );
  assert.equal(cfgRes.stderr, "");
  const configs = JSON.parse(cfgRes.stdout);
  assert.equal(configs.gatewayModel, "flashpoint/cegis-spot");
  assert.match(configs.gatewayCurl, /flashpoint\/cegis-spot/);
  assert.match(configs.anthropicCurl, /flashpoint\/cegis-spot/);
  assert.match(configs.gatewayCurl, /accounts\/acme\/models\/sec-lora-v1/);
});

test("MCP tools expose and validate servingTier & loraModel and return attestation & cegisRepair", async () => {
  const cegisTool = MCP_TOOLS.find((t) => t.name === "flashpoint_cegis_fix");
  const routeTool = MCP_TOOLS.find((t) => t.name === "flashpoint_nexus_route");
  assert.ok(cegisTool.inputSchema.properties.servingTier);
  assert.ok(cegisTool.inputSchema.properties.loraModel);
  assert.ok(routeTool.inputSchema.properties.servingTier);
  assert.ok(routeTool.inputSchema.properties.loraModel);

  const loraId = "accounts/acme/models/sec-lora-v1";

  // flashpoint_nexus_route with spot + loraModel
  const routeRes = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 101,
    method: "tools/call",
    params: {
      name: "flashpoint_nexus_route",
      arguments: {
        buggyCode: BOUNDARY_BUGGY_CODE,
        baselineTests: BOUNDARY_TESTS,
        servingTier: "spot",
        loraModel: loraId
      }
    }
  });
  assert.equal(routeRes.result.isError, false);
  const routeJson = JSON.parse(routeRes.result.content[0].text);
  assert.equal(routeJson.servingTier, "spot");
  assert.equal(routeJson.loraAdapter, loraId);
  assert.equal(routeJson.lanes.surgical.modelId, loraId);
  assert.equal(routeJson.lanes.hardened.modelId, "kimi-k3p1-pro-us-spot");
  assert.equal(routeJson.lanes.adversarial.modelId, "glm-5p3-us-spot");

  // flashpoint_cegis_fix with spot + loraModel on webhook-idempotency (triggers R2 CEGIS)
  const fixRes = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 102,
    method: "tools/call",
    params: {
      name: "flashpoint_cegis_fix",
      arguments: {
        scenarioId: "webhook-idempotency",
        servingTier: "spot",
        loraModel: loraId,
        executionMode: "replay"
      }
    }
  });
  assert.equal(fixRes.result.isError, false);
  const fixJson = JSON.parse(fixRes.result.content[0].text);
  assert.equal(fixJson.passedAll, true);
  assert.equal(fixJson.servingTier, "spot");
  assert.equal(fixJson.loraAdapter, loraId);
  assert.equal(fixJson.cegisRoundsUsed, 2);
  assert.ok(fixJson.cegisRepair, "should include cegisRepair when Round 2 triggers");
  assert.equal(fixJson.cegisRepair.passedAll, true);
  assert.ok(fixJson.attestation, "should include SHA-256 attestation");
  assert.match(fixJson.attestation.digests.bundleSha256, /^[a-f0-9]{64}$/);
  assert.equal(fixJson.attestation.servingTier, "spot");
  assert.equal(fixJson.attestation.loraAdapter, loraId);

  // Reject invalid loraModel cleanly with isError: true in both tools
  const badCegis = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 103,
    method: "tools/call",
    params: {
      name: "flashpoint_cegis_fix",
      arguments: {
        scenarioId: "webhook-idempotency",
        loraModel: "not-a-valid-lora-id"
      }
    }
  });
  assert.equal(badCegis.result.isError, true);
  assert.match(badCegis.result.content[0].text, /Invalid loraModel/);

  const badRoute = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 104,
    method: "tools/call",
    params: {
      name: "flashpoint_nexus_route",
      arguments: {
        buggyCode: BOUNDARY_BUGGY_CODE,
        loraModel: "bad/lora"
      }
    }
  });
  assert.equal(badRoute.result.isError, true);
  assert.match(badRoute.result.content[0].text, /Invalid loraModel/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI_PATH = path.join(ROOT_DIR, "bin", "flashpoint.mjs");

test("bin/flashpoint.mjs passes node --check syntax validation", async () => {
  const { stderr } = await execFileAsync(process.execPath, ["--check", CLI_PATH], { cwd: ROOT_DIR });
  assert.equal(stderr, "");
});

test("flashpoint --help documents mcp, ci, --attest, and nexus-config mcp harness", async () => {
  const { stdout, stderr } = await execFileAsync(process.execPath, [CLI_PATH, "--help"], {
    cwd: ROOT_DIR
  });

  assert.equal(stderr, "");
  assert.match(stdout, /\bmcp\b/);
  assert.match(stdout, /\bci\b/);
  assert.match(stdout, /--attest\b/);
  assert.match(stdout, /claude\|codex\|opencode\|mcp\|all/);
});

test("flashpoint nexus-config --harness mcp prints MCP CLI and .mcp.json configuration", async () => {
  const textRes = await execFileAsync(
    process.execPath,
    [CLI_PATH, "nexus-config", "--harness", "mcp"],
    { cwd: ROOT_DIR }
  );
  assert.equal(textRes.stderr, "");
  assert.match(textRes.stdout, /claude mcp add flashpoint -- node \.\/bin\/flashpoint\.mjs mcp/);
  assert.match(textRes.stdout, /\.mcp\.json/);
  assert.match(textRes.stdout, /"mcpServers"/);

  const jsonRes = await execFileAsync(
    process.execPath,
    [CLI_PATH, "nexus-config", "--harness", "mcp", "--json"],
    { cwd: ROOT_DIR }
  );
  const parsed = JSON.parse(jsonRes.stdout);
  assert.match(parsed.mcp.command, /claude mcp add flashpoint/);
  assert.equal(parsed.mcp.configPath, ".mcp.json");
});

test("flashpoint ci runs 2-round CEGIS verification and writes SHA-256 --attest receipt", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "flashpoint-cli-v2-"));
  const receiptPath = path.join(tmpDir, "nested", "attestation.json");

  try {
    const jsonRes = await execFileAsync(
      process.execPath,
      [CLI_PATH, "ci", "webhook-idempotency", "--replay", "--attest", receiptPath, "--json"],
      { cwd: ROOT_DIR }
    );
    assert.equal(jsonRes.stderr, "");
    const payload = JSON.parse(jsonRes.stdout);
    assert.equal(payload.scenarioId, "webhook-idempotency");
    assert.equal(payload.winner.passedAll, true);
    assert.equal(payload.cegisRoundsUsed, 2);
    assert.match(payload.attestation.digests.bundleSha256, /^[a-f0-9]{64}$/);

    const savedReceipt = JSON.parse(await fs.readFile(receiptPath, "utf8"));
    assert.equal(savedReceipt.verified, true);
    assert.equal(savedReceipt.scenarioId, "webhook-idempotency");
    assert.equal(savedReceipt.digests.bundleSha256, payload.attestation.digests.bundleSha256);

    const summaryRes = await execFileAsync(
      process.execPath,
      [CLI_PATH, "ci", "webhook-idempotency", "--replay"],
      { cwd: ROOT_DIR }
    );
    assert.match(summaryRes.stdout, /Flashpoint CI Verification: PASS/);
    assert.match(summaryRes.stdout, /TAP Score:\s+5\/5 passed/);
    assert.match(summaryRes.stdout, /SHA-256:\s+[a-f0-9]{64}/);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("flashpoint ci rejects missing local files, unknown scenarios, and missing --attest values cleanly", async () => {
  await assert.rejects(
    execFileAsync(
      process.execPath,
      [CLI_PATH, "ci", "./does-not-exist.mjs", "./does-not-exist.test.mjs"],
      { cwd: ROOT_DIR }
    ),
    (err) => {
      assert.notEqual(err.code, 0);
      assert.match(err.stderr, /flashpoint error:/);
      assert.match(err.stderr, /ENOENT|no such file/i);
      return true;
    }
  );

  await assert.rejects(
    execFileAsync(process.execPath, [CLI_PATH, "ci", "nonexistent-scenario"], {
      cwd: ROOT_DIR
    }),
    (err) => {
      assert.notEqual(err.code, 0);
      assert.match(err.stderr, /Unknown scenario/);
      return true;
    }
  );

  await assert.rejects(
    execFileAsync(process.execPath, [CLI_PATH, "ci", "webhook-idempotency", "--attest"], {
      cwd: ROOT_DIR
    }),
    (err) => {
      assert.notEqual(err.code, 0);
      assert.match(err.stderr, /Missing value for --attest/);
      return true;
    }
  );
});

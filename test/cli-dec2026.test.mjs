import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI_PATH = path.join(ROOT_DIR, "bin", "flashpoint.mjs");

test("flashpoint --help documents --tier and --lora flags", async () => {
  const { stdout, stderr } = await execFileAsync(process.execPath, [CLI_PATH, "--help"], {
    cwd: ROOT_DIR
  });

  assert.equal(stderr, "");
  assert.match(stdout, /--tier\b/);
  assert.match(stdout, /ultrafast\|spot/);
  assert.match(stdout, /--lora\b/);
  assert.match(stdout, /FIREWORKS_LORA_ADAPTER/);
});

test("flashpoint rejects invalid --tier and invalid --lora values cleanly", async () => {
  await assert.rejects(
    execFileAsync(process.execPath, [CLI_PATH, "ci", "webhook-idempotency", "--tier", "turbo"], {
      cwd: ROOT_DIR
    }),
    (err) => {
      assert.notEqual(err.code, 0);
      assert.match(err.stderr, /Invalid --tier/);
      return true;
    }
  );

  await assert.rejects(
    execFileAsync(process.execPath, [CLI_PATH, "race", "webhook-idempotency", "--lora", "bad-lora-id"], {
      cwd: ROOT_DIR
    }),
    (err) => {
      assert.notEqual(err.code, 0);
      assert.match(err.stderr, /Invalid --lora/);
      return true;
    }
  );
});

test("flashpoint ci webhook-idempotency --tier spot --replay --json succeeds with servingTier spot and *-us-spot models", async () => {
  const { stdout, stderr } = await execFileAsync(
    process.execPath,
    [CLI_PATH, "ci", "webhook-idempotency", "--tier", "spot", "--replay", "--json"],
    { cwd: ROOT_DIR }
  );

  assert.equal(stderr, "");
  const payload = JSON.parse(stdout);
  assert.equal(payload.scenarioId, "webhook-idempotency");
  assert.equal(payload.servingTier, "spot");
  assert.equal(payload.winner.passedAll, true);

  const laneModels = (payload.lanes || []).map((l) => l.modelId);
  assert.ok(laneModels.length >= 3);
  assert.ok(laneModels.includes("deepseek-v4p1-flash-1017-us-spot"));
  assert.ok(laneModels.includes("kimi-k3p1-pro-us-spot"));
  assert.ok(laneModels.includes("glm-5p3-us-spot"));
});

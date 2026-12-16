import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI_PATH = path.join(ROOT_DIR, "bin", "flashpoint.mjs");
const BENCH_PATH = path.join(ROOT_DIR, "scripts", "benchmark.mjs");

test("bin/flashpoint.mjs and scripts/benchmark.mjs pass node --check syntax validation", async () => {
  const cliCheck = await execFileAsync(process.execPath, ["--check", CLI_PATH], { cwd: ROOT_DIR });
  assert.equal(cliCheck.stderr, "");

  const benchCheck = await execFileAsync(process.execPath, ["--check", BENCH_PATH], { cwd: ROOT_DIR });
  assert.equal(benchCheck.stderr, "");
});

test("flashpoint --help prints usage and all CLI subcommands", async () => {
  const { stdout, stderr } = await execFileAsync(process.execPath, [CLI_PATH, "--help"], {
    cwd: ROOT_DIR
  });

  assert.equal(stderr, "");
  assert.match(stdout, /Flashpoint/i);
  assert.match(stdout, /\blist\b/);
  assert.match(stdout, /\brace\b/);
  assert.match(stdout, /\bfix\b/);
  assert.match(stdout, /\bmutate\b/);
  assert.match(stdout, /\bnexus-config\b/);
  assert.match(stdout, /--mode <open-weight\|nexus-auto>/);
});

test("flashpoint help alias prints identical usage output", async () => {
  const helpFlag = await execFileAsync(process.execPath, [CLI_PATH, "--help"], { cwd: ROOT_DIR });
  const helpCmd = await execFileAsync(process.execPath, [CLI_PATH, "help"], { cwd: ROOT_DIR });
  assert.equal(helpCmd.stdout, helpFlag.stdout);
});

test("flashpoint rejects invalid --mode values cleanly", async () => {
  await assert.rejects(
    execFileAsync(process.execPath, [CLI_PATH, "list", "--mode", "invalid-track"], {
      cwd: ROOT_DIR
    }),
    (err) => {
      assert.notEqual(err.code, 0);
      assert.match(err.stderr, /Invalid --mode/);
      return true;
    }
  );
});

test("scripts/benchmark.mjs --help prints usage", async () => {
  const { stdout, stderr } = await execFileAsync(process.execPath, [BENCH_PATH, "--help"], {
    cwd: ROOT_DIR
  });
  assert.equal(stderr, "");
  assert.match(stdout, /--write-doc/);
  assert.match(stdout, /--mode open-weight\|nexus-auto/);
});

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  MCP_PROTOCOL_VERSION,
  MCP_TOOLS,
  handleMcpRequest
} from "../src/mcp/server.mjs";
import {
  generateHeuristicRepairs,
  synthesizeOfflineCandidates
} from "../src/sandbox/synthesizer.mjs";
import * as verifier from "../src/sandbox/verifier.mjs";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MCP_SERVER_PATH = path.join(ROOT_DIR, "src", "mcp", "server.mjs");

const CART_BUGGY_CODE = `export function calculateTierDiscount(subtotal) {
  if (subtotal > 100) {
    return { tier: "gold", rate: 0.15, total: Number((subtotal * 0.85).toFixed(2)) };
  }
  return { tier: "standard", rate: 0, total: subtotal };
}
`;

const CART_BASELINE_TESTS = `import test from "node:test";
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

test("generateHeuristicRepairs yields priority-ordered single-line repairs for common faults", () => {
  const guardSample = [
    "export function check(inflight, id) {",
    "  if (false && inflight.has(id)) return true;",
    "  // [fault] inflight.delete(id);",
    "  /* fault: removed inflight.delete */",
    "  const dt = now - lastSeen;",
    "  return Math.min(0, dt);",
    "}"
  ].join("\n");

  const repairs = generateHeuristicRepairs(guardSample);
  assert.ok(repairs.length >= 5);
  assert.match(repairs[0].patchedCode, /if \(inflight\.has\(id\)\) return true;/);
  assert.ok(repairs.some((r) => /\n  inflight\.delete\(id\);/.test(r.patchedCode)));
  assert.ok(repairs.some((r) => /inflight\.delete\(event\.id\);/.test(r.patchedCode)));
  assert.ok(repairs.some((r) => /Math\.max\(0, now - lastSeen\)/.test(r.patchedCode)));
  assert.ok(repairs.some((r) => /Math\.max\(0, dt\)/.test(r.patchedCode)));
});

test("synthesizeOfflineCandidates repairs custom cart-discount boundary bug (subtotal > 100 -> >= 100)", async () => {
  const result = await synthesizeOfflineCandidates({
    buggyCode: CART_BUGGY_CODE,
    baselineTests: CART_BASELINE_TESTS,
    verifier
  });

  assert.equal(result.matchedRepair, true);
  assert.match(result.candidates.surgical.patchedCode, /subtotal >= 100/);

  const verified = await verifier.verifyCandidate({
    buggyCode: CART_BUGGY_CODE,
    patchedCode: result.candidates.surgical.patchedCode,
    baselineTests: CART_BASELINE_TESTS,
    adversarialTests: result.candidates.adversarial.adversarialTests
  });
  assert.equal(verified.passedAll, true);
  assert.equal(verified.passedBaseline, true);
  assert.equal(verified.passedAdversarial, true);
});

test("synthesizeOfflineCandidates repairs injected if (false && ...) guard bypass fault", async () => {
  const buggyCode = `export function dedupeOnce(seen, key) {
  if (false && seen.has(key)) {
    return { accepted: false };
  }
  seen.add(key);
  return { accepted: true };
}
`;
  const baselineTests = `import test from "node:test";
import assert from "node:assert/strict";
import { dedupeOnce } from "./target.mjs";

test("rejects duplicate keys", () => {
  const seen = new Set();
  assert.equal(dedupeOnce(seen, "k1").accepted, true);
  assert.equal(dedupeOnce(seen, "k1").accepted, false);
});
`;

  const result = await synthesizeOfflineCandidates({
    buggyCode,
    baselineTests,
    verifier
  });

  assert.equal(result.matchedRepair, true);
  assert.match(result.candidates.surgical.patchedCode, /if \(seen\.has\(key\)\)/);
  assert.doesNotMatch(result.candidates.surgical.patchedCode, /false &&/);

  const verified = await verifier.verifyCandidate({
    buggyCode,
    patchedCode: result.candidates.surgical.patchedCode,
    baselineTests,
    adversarialTests: result.candidates.adversarial.adversarialTests
  });
  assert.equal(verified.passedAll, true);
});

test("synthesizeOfflineCandidates repairs off-by-one += 2 and + 2 arithmetic faults", async () => {
  const buggyCode = `export function stepCounter(items) {
  let count = 0;
  for (let i = 0; i < items.length; i += 2) {
    count += 1;
  }
  return count;
}

export function nextOffset(idx) {
  return idx + 2;
}
`;
  const plusEqTests = `import test from "node:test";
import assert from "node:assert/strict";
import { stepCounter } from "./target.mjs";

test("counts every element", () => {
  assert.equal(stepCounter(["a", "b", "c", "d"]), 4);
});
`;

  const resPlusEq = await synthesizeOfflineCandidates({
    buggyCode,
    baselineTests: plusEqTests,
    verifier
  });
  assert.equal(resPlusEq.matchedRepair, true);
  assert.match(resPlusEq.candidates.surgical.patchedCode, /i \+= 1/);

  const buggyPlusTwo = `export function nextPage(page) {
  return page + 2;
}
`;
  const plusTwoTests = `import test from "node:test";
import assert from "node:assert/strict";
import { nextPage } from "./target.mjs";

test("increments page by 1", () => {
  assert.equal(nextPage(1), 2);
  assert.equal(nextPage(4), 5);
});
`;

  const resPlusTwo = await synthesizeOfflineCandidates({
    buggyCode: buggyPlusTwo,
    baselineTests: plusTwoTests,
    verifier
  });
  assert.equal(resPlusTwo.matchedRepair, true);
  assert.match(resPlusTwo.candidates.surgical.patchedCode, /page \+ 1/);
});

test("synthesizeOfflineCandidates falls back cleanly to buggyCode when no heuristic passes", async () => {
  const unfixableCode = `export function broken() { return 42; }\n`;
  const failingTests = `import test from "node:test";
import assert from "node:assert/strict";
import { broken } from "./target.mjs";
test("expects 99", () => { assert.equal(broken(), 99); });
`;

  const result = await synthesizeOfflineCandidates({
    buggyCode: unfixableCode,
    baselineTests: failingTests,
    verifier
  });

  assert.equal(result.matchedRepair, false);
  assert.equal(result.candidates.surgical.patchedCode, unfixableCode);
  assert.equal(result.candidates.hardened.patchedCode, unfixableCode);
  assert.equal(result.candidates.adversarial.patchedCode, unfixableCode);
  assert.match(result.candidates.adversarial.adversarialTests, /from "\.\/target\.mjs"/);
});

test("handleMcpRequest supports initialize, notifications/initialized, ping, tools/list, and all 4 tools/call", async () => {
  const initRes = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: MCP_PROTOCOL_VERSION }
  });
  assert.equal(initRes.jsonrpc, "2.0");
  assert.equal(initRes.id, 1);
  assert.equal(initRes.result.protocolVersion, MCP_PROTOCOL_VERSION);
  assert.equal(initRes.result.serverInfo.name, "flashpoint-mcp");

  const notifRes = await handleMcpRequest({
    jsonrpc: "2.0",
    method: "notifications/initialized"
  });
  assert.equal(notifRes, null);

  const pingRes = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 2,
    method: "ping"
  });
  assert.deepEqual(pingRes, { jsonrpc: "2.0", id: 2, result: {} });

  const listRes = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/list"
  });
  assert.equal(listRes.result.tools.length, 4);
  assert.deepEqual(
    listRes.result.tools.map((t) => t.name),
    MCP_TOOLS.map((t) => t.name)
  );

  // 1. flashpoint_verify_sandbox
  const verifyRes = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: {
      name: "flashpoint_verify_sandbox",
      arguments: {
        code: CART_BUGGY_CODE,
        testCode: CART_BASELINE_TESTS
      }
    }
  });
  assert.equal(verifyRes.result.isError, false);
  const verifyJson = JSON.parse(verifyRes.result.content[0].text);
  assert.equal(verifyJson.passed, false);
  assert.equal(verifyJson.passedCount, 2);
  assert.equal(verifyJson.failedCount, 1);

  // 2. flashpoint_mutate_fault
  const cleanCartCode = CART_BUGGY_CODE.replace("subtotal > 100", "subtotal >= 100");
  const mutateRes = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: {
      name: "flashpoint_mutate_fault",
      arguments: {
        code: cleanCartCode,
        testCode: CART_BASELINE_TESTS
      }
    }
  });
  assert.equal(mutateRes.result.isError, false);
  const mutateJson = JSON.parse(mutateRes.result.content[0].text);
  assert.equal(mutateJson.mutated, true);
  assert.equal(mutateJson.baselineResult.passed, false);

  // 3. flashpoint_nexus_route
  const routeRes = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 6,
    method: "tools/call",
    params: {
      name: "flashpoint_nexus_route",
      arguments: {
        buggyCode: CART_BUGGY_CODE,
        baselineTests: CART_BASELINE_TESTS,
        routingMode: "nexus-auto"
      }
    }
  });
  assert.equal(routeRes.result.isError, false);
  const routeJson = JSON.parse(routeRes.result.content[0].text);
  assert.equal(routeJson.routingMode, "nexus-auto");
  assert.ok(routeJson.complexity.score >= 1);
  assert.equal(routeJson.lanes.hardened.modelId, "auto");
  assert.ok(routeJson.costComparison.frontierCostUsd >= 0);

  // 4. flashpoint_cegis_fix (custom code + offline synthesizer)
  const fixCustomRes = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 7,
    method: "tools/call",
    params: {
      name: "flashpoint_cegis_fix",
      arguments: {
        buggyCode: CART_BUGGY_CODE,
        baselineTests: CART_BASELINE_TESTS,
        executionMode: "replay"
      }
    }
  });
  assert.equal(fixCustomRes.result.isError, false);
  const fixCustomJson = JSON.parse(fixCustomRes.result.content[0].text);
  assert.equal(fixCustomJson.passedAll, true);
  assert.equal(fixCustomJson.matchedOfflineRepair, true);
  assert.match(fixCustomJson.patchedCode, /subtotal >= 100/);
  assert.match(fixCustomJson.unifiedDiff, /\+  if \(subtotal >= 100\)/);

  // 5. flashpoint_cegis_fix (built-in scenario)
  const fixScenarioRes = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 8,
    method: "tools/call",
    params: {
      name: "flashpoint_cegis_fix",
      arguments: {
        scenarioId: "webhook-idempotency",
        executionMode: "replay"
      }
    }
  });
  assert.equal(fixScenarioRes.result.isError, false);
  const fixScenarioJson = JSON.parse(fixScenarioRes.result.content[0].text);
  assert.equal(fixScenarioJson.passedAll, true);
  assert.equal(fixScenarioJson.cegisRoundsUsed, 2);
});

test("MCP stdio child process handles newline-delimited JSON-RPC end-to-end with zero stdout corruption", async () => {
  const requests = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: MCP_PROTOCOL_VERSION } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
    {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "flashpoint_verify_sandbox",
        arguments: { code: CART_BUGGY_CODE, testCode: CART_BASELINE_TESTS }
      }
    },
    {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "flashpoint_cegis_fix",
        arguments: {
          buggyCode: CART_BUGGY_CODE,
          baselineTests: CART_BASELINE_TESTS,
          executionMode: "replay"
        }
      }
    }
  ];

  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [MCP_SERVER_PATH], {
      cwd: ROOT_DIR,
      stdio: ["pipe", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));

    for (const msg of requests) {
      child.stdin.write(`${JSON.stringify(msg)}\n`);
    }
    child.stdin.end();
  });

  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");

  const lines = result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  assert.equal(lines.length, 4, "must emit exactly 4 JSON-RPC responses (no response for notification)");

  const parsed = lines.map((line) => JSON.parse(line));
  assert.deepEqual(
    parsed.map((m) => m.id),
    [1, 2, 3, 4]
  );
  assert.equal(parsed[0].result.protocolVersion, MCP_PROTOCOL_VERSION);
  assert.equal(parsed[1].result.tools.length, 4);

  const verifyOut = JSON.parse(parsed[2].result.content[0].text);
  assert.equal(verifyOut.passed, false);
  assert.equal(verifyOut.failedCount, 1);

  const fixOut = JSON.parse(parsed[3].result.content[0].text);
  assert.equal(fixOut.passedAll, true);
  assert.match(fixOut.patchedCode, /subtotal >= 100/);
});

test("MCP stdio child process also supports Content-Length framed JSON-RPC", async () => {
  const encodeFramed = (msg) => {
    const json = JSON.stringify(msg);
    return `Content-Length: ${Buffer.byteLength(json, "utf8")}\r\n\r\n${json}`;
  };

  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [MCP_SERVER_PATH], {
      cwd: ROOT_DIR,
      stdio: ["pipe", "pipe", "pipe"]
    });

    const chunks = [];
    let stderr = "";
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) =>
      resolve({ code, stdout: Buffer.concat(chunks).toString("utf8"), stderr })
    );

    const payload =
      encodeFramed({ jsonrpc: "2.0", id: 10, method: "initialize" }) +
      encodeFramed({ jsonrpc: "2.0", id: 11, method: "tools/list" });

    // Split payload across multiple writes to verify partial frame buffering
    const mid = Math.floor(payload.length / 2);
    child.stdin.write(payload.slice(0, mid));
    child.stdin.write(payload.slice(mid));
    child.stdin.end();
  });

  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");

  const frames = [];
  let rest = Buffer.from(result.stdout, "utf8");
  while (rest.length > 0) {
    const sep = rest.indexOf("\r\n\r\n");
    assert.ok(sep !== -1, "response must use Content-Length framing");
    const header = rest.subarray(0, sep).toString("latin1");
    const lenMatch = header.match(/Content-Length:\s*(\d+)/i);
    assert.ok(lenMatch);
    const len = Number(lenMatch[1]);
    const start = sep + 4;
    frames.push(JSON.parse(rest.subarray(start, start + len).toString("utf8")));
    rest = rest.subarray(start + len);
  }

  assert.equal(frames.length, 2);
  assert.equal(frames[0].id, 10);
  assert.equal(frames[0].result.protocolVersion, MCP_PROTOCOL_VERSION);
  assert.equal(frames[1].id, 11);
  assert.equal(frames[1].result.tools.length, 4);
});

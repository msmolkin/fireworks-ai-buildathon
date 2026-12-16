import { pathToFileURL } from "node:url";
import {
  compareAgainstFrontier,
  estimateCostUsd,
  isValidFireworksLoraId
} from "../nexus/catalog.mjs";
import { runSpeculativeRace } from "../nexus/racer.mjs";
import { routeIncident } from "../nexus/router.mjs";
import { listCandidateMutations, mutateCode } from "../sandbox/mutator.mjs";
import { synthesizeOfflineCandidates } from "../sandbox/synthesizer.mjs";
import { runBaseline, verifyCandidate } from "../sandbox/verifier.mjs";
import { getScenarioById, listScenarios } from "../scenarios/index.mjs";

export const MCP_PROTOCOL_VERSION = "2024-11-05";

export const MCP_TOOLS = Object.freeze([
  Object.freeze({
    name: "flashpoint_cegis_fix",
    description:
      "Run Flashpoint's 2-round CEGIS speculative verification race on a built-in incident scenario or custom ESM module and node:test suite, returning the verified winning patch and unified diff.",
    inputSchema: {
      type: "object",
      properties: {
        scenarioId: {
          type: "string",
          description: "Optional built-in scenario ID (e.g., webhook-idempotency, rate-limiter-drift)."
        },
        buggyCode: {
          type: "string",
          description: "Custom ESM module source code (target.mjs) to repair and verify."
        },
        baselineTests: {
          type: "string",
          description: "Custom node:test ESM suite importing './target.mjs'."
        },
        stackTrace: {
          type: "string",
          description: "Optional runtime stack trace or error diagnostic."
        },
        routingMode: {
          type: "string",
          enum: ["open-weight", "nexus-auto"],
          description: "Fireworks Nexus routing track (default: open-weight)."
        },
        servingTier: {
          type: "string",
          enum: ["ultrafast", "spot"],
          description: "Fireworks serving tier: ultrafast or 50%-off spot CI (default: ultrafast)."
        },
        loraModel: {
          type: "string",
          description: "Optional Serverless LoRA adapter ID (accounts/<org>/models/<adapter>) for Lane A."
        },
        executionMode: {
          type: "string",
          enum: ["auto", "live", "replay"],
          description: "Execution mode (auto uses live Fireworks API if FIREWORKS_API_KEY is set, otherwise offline replay/synthesizer)."
        }
      },
      additionalProperties: false
    }
  }),
  Object.freeze({
    name: "flashpoint_verify_sandbox",
    description:
      "Execute an ESM module and node:test suite inside Flashpoint's isolated ephemeral TAP sandbox with timeout and environment-stripping guards.",
    inputSchema: {
      type: "object",
      properties: {
        code: {
          type: "string",
          description: "ESM target code written to target.mjs."
        },
        testCode: {
          type: "string",
          description: "ESM node:test suite importing './target.mjs'."
        },
        timeoutMs: {
          type: "number",
          description: "Optional sandbox execution timeout in milliseconds (default: 2500)."
        }
      },
      required: ["code", "testCode"],
      additionalProperties: false
    }
  }),
  Object.freeze({
    name: "flashpoint_mutate_fault",
    description:
      "Inject a deterministic single-line semantic fault into clean ESM code, optionally confirming with node:test that the injected fault breaks tests.",
    inputSchema: {
      type: "object",
      properties: {
        code: {
          type: "string",
          description: "Clean ESM source code to mutate."
        },
        testCode: {
          type: "string",
          description: "Optional node:test suite used to pick a test-breaking mutation."
        },
        timeoutMs: {
          type: "number",
          description: "Optional sandbox timeout in milliseconds when verifying mutations."
        }
      },
      required: ["code"],
      additionalProperties: false
    }
  }),
  Object.freeze({
    name: "flashpoint_nexus_route",
    description:
      "Compute AST/lexical incident complexity, assign Fireworks Nexus Ultra-fast/Auto models across CEGIS lanes, and compare latency and cost against a 45 tok/s closed frontier baseline.",
    inputSchema: {
      type: "object",
      properties: {
        buggyCode: {
          type: "string",
          description: "Incident ESM source code to analyze and route."
        },
        baselineTests: {
          type: "string",
          description: "Optional test suite included in prompt token sizing."
        },
        stackTrace: {
          type: "string",
          description: "Optional stack trace or failure log."
        },
        routingMode: {
          type: "string",
          enum: ["open-weight", "nexus-auto"],
          description: "Routing track (default: open-weight)."
        },
        servingTier: {
          type: "string",
          enum: ["ultrafast", "spot"],
          description: "Fireworks serving tier: ultrafast or 50%-off spot CI (default: ultrafast)."
        },
        loraModel: {
          type: "string",
          description: "Optional Serverless LoRA adapter ID (accounts/<org>/models/<adapter>) for Lane A."
        }
      },
      required: ["buggyCode"],
      additionalProperties: false
    }
  })
]);

function resolveDeps(deps = {}) {
  return {
    scenarios: deps.scenarios || { getScenarioById, listScenarios },
    verifier: deps.verifier || { runBaseline, verifyCandidate },
    mutator: deps.mutator || { listCandidateMutations, mutateCode },
    router: deps.router || { routeIncident },
    racer: deps.racer || { runSpeculativeRace },
    synthesizer: deps.synthesizer || { synthesizeOfflineCandidates },
    catalog: deps.catalog || { compareAgainstFrontier, estimateCostUsd, isValidFireworksLoraId }
  };
}

function resolveServingAndLoraArgs(args = {}, resolved) {
  const rawTier = args.servingTier;
  if (
    rawTier !== undefined &&
    rawTier !== null &&
    rawTier !== "" &&
    rawTier !== "ultrafast" &&
    rawTier !== "spot"
  ) {
    throw new Error(`Invalid servingTier "${rawTier}". Expected "ultrafast" or "spot".`);
  }
  const servingTier = rawTier === "spot" ? "spot" : "ultrafast";

  const rawLora =
    args.loraModel === undefined || args.loraModel === null ? "" : String(args.loraModel).trim();
  const checkLora = resolved?.catalog?.isValidFireworksLoraId || isValidFireworksLoraId;
  if (rawLora && !checkLora(rawLora)) {
    throw new Error(
      `Invalid loraModel "${rawLora}". Expected "accounts/<org>/models/<adapter>".`
    );
  }

  return { servingTier, loraModel: rawLora };
}

function formatToolResult(payload, isError = false) {
  return {
    content: [
      {
        type: "text",
        text: typeof payload === "string" ? payload : JSON.stringify(payload, null, 2)
      }
    ],
    isError
  };
}

function makeJsonRpcError(id, code, message, data) {
  const error = { code, message };
  if (data !== undefined) {
    error.data = data;
  }
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    error
  };
}

async function executeCegisFix(args, resolved) {
  const { servingTier, loraModel } = resolveServingAndLoraArgs(args, resolved);
  const scenarioId = typeof args.scenarioId === "string" ? args.scenarioId.trim() : "";
  const hasCustomCode = Boolean(
    String(args.buggyCode || "").trim() && String(args.baselineTests || "").trim()
  );

  const builtInScenario =
    scenarioId && scenarioId !== "custom"
      ? resolved.scenarios.getScenarioById(scenarioId)
      : null;

  if (scenarioId && scenarioId !== "custom" && !builtInScenario && !hasCustomCode) {
    throw new Error(`Scenario not found: ${scenarioId}`);
  }
  if (!builtInScenario && !hasCustomCode) {
    throw new Error("Provide either a valid scenarioId or both buggyCode and baselineTests.");
  }

  let effectiveScenario = builtInScenario;
  let synthesized = null;
  let requestedExecutionMode = args.executionMode || "auto";

  if (!builtInScenario && hasCustomCode) {
    synthesized = await resolved.synthesizer.synthesizeOfflineCandidates({
      buggyCode: args.buggyCode,
      baselineTests: args.baselineTests,
      verifier: resolved.verifier
    });

    effectiveScenario = {
      id: scenarioId || "custom",
      buggyCode: args.buggyCode,
      baselineTests: args.baselineTests,
      stackTrace: args.stackTrace || "",
      adversarialTests: synthesized.candidates.adversarial.adversarialTests,
      candidates: synthesized.candidates
    };

    const hasApiKey = Boolean(String(process.env.FIREWORKS_API_KEY || "").trim());
    if (!hasApiKey && requestedExecutionMode !== "live") {
      requestedExecutionMode = "replay";
    }
  }

  const raceResult = await resolved.racer.runSpeculativeRace({
    scenario: effectiveScenario,
    synthesizedCandidates: synthesized?.candidates || null,
    buggyCode: args.buggyCode,
    baselineTests: args.baselineTests,
    stackTrace: args.stackTrace,
    routingMode: args.routingMode || "open-weight",
    servingTier,
    loraModel,
    executionMode: requestedExecutionMode,
    credentials: {
      apiKey: process.env.FIREWORKS_API_KEY || "",
      anthropicApiKey: process.env.ANTHROPIC_API_KEY || "",
      openaiApiKey: process.env.OPENAI_API_KEY || "",
      baseUrl: process.env.FIREWORKS_BASE_URL,
      loraModel: loraModel || process.env.FIREWORKS_LORA_ADAPTER || ""
    },
    verifier: resolved.verifier
  });

  const winner = raceResult.winner || {};
  const resolvedServingTier = raceResult.servingTier || servingTier;
  const resolvedLoraAdapter = raceResult.loraAdapter ?? (loraModel || null);

  return {
    scenarioId: raceResult.scenarioId,
    routingMode: raceResult.routingMode,
    servingTier: resolvedServingTier,
    loraAdapter: resolvedLoraAdapter,
    executionMode: raceResult.executionMode,
    cegisRoundsUsed: raceResult.cegisRoundsUsed,
    counterexamplesCaught: raceResult.counterexamplesCaught,
    matchedOfflineRepair: synthesized ? synthesized.matchedRepair : undefined,
    passedAll: Boolean(winner.passedAll),
    winner: {
      strategy: winner.strategy,
      modelId: winner.modelId,
      apiModel: winner.apiModel,
      rationale: winner.rationale,
      passedBaseline: Boolean(winner.passedBaseline),
      passedAdversarial: Boolean(winner.passedAdversarial),
      passedAll: Boolean(winner.passedAll),
      totalTestsPassed: winner.totalTestsPassed ?? 0,
      totalTestsRun: winner.totalTestsRun ?? 0
    },
    ...(raceResult.cegisRepair
      ? {
          cegisRepair: {
            lane: raceResult.cegisRepair.lane,
            strategy: raceResult.cegisRepair.strategy,
            round: raceResult.cegisRepair.round,
            modelId: raceResult.cegisRepair.modelId,
            apiModel: raceResult.cegisRepair.apiModel,
            rationale: raceResult.cegisRepair.rationale,
            counterexampleCaught: raceResult.cegisRepair.counterexampleCaught,
            beforeScore: raceResult.cegisRepair.beforeScore,
            afterScore: raceResult.cegisRepair.afterScore,
            passedBaseline: Boolean(raceResult.cegisRepair.passedBaseline),
            passedAdversarial: Boolean(raceResult.cegisRepair.passedAdversarial),
            passedAll: Boolean(raceResult.cegisRepair.passedAll),
            totalTestsPassed: raceResult.cegisRepair.totalTestsPassed ?? 0,
            totalTestsRun: raceResult.cegisRepair.totalTestsRun ?? 0,
            unifiedDiff:
              raceResult.cegisRepair.unifiedDiff ||
              raceResult.cegisRepair.diff?.unifiedDiff ||
              ""
          }
        }
      : {}),
    unifiedDiff: winner.diff?.unifiedDiff || winner.unifiedDiff || "",
    patchedCode: winner.patchedCode || "",
    summaryMetrics: raceResult.summaryMetrics,
    baseline: {
      passed: Boolean(raceResult.baseline?.passed),
      passedCount: raceResult.baseline?.passedCount ?? 0,
      failedCount: raceResult.baseline?.failedCount ?? 0,
      totalCount: raceResult.baseline?.totalCount ?? 0
    },
    attestation: raceResult.attestation || null,
    postmortemMarkdown: raceResult.postmortemMarkdown || null
  };
}

async function executeVerifySandbox(args, resolved) {
  if (typeof args.code !== "string" || typeof args.testCode !== "string") {
    throw new Error("flashpoint_verify_sandbox requires string `code` and `testCode` arguments.");
  }

  return resolved.verifier.runBaseline({
    buggyCode: args.code,
    baselineTests: args.testCode,
    timeoutMs: args.timeoutMs
  });
}

async function executeMutateFault(args, resolved) {
  if (typeof args.code !== "string") {
    throw new Error("flashpoint_mutate_fault requires a string `code` argument.");
  }

  const sourceCode = args.code;
  const testCode = typeof args.testCode === "string" ? args.testCode : "";

  if (!testCode.trim()) {
    const mutation = resolved.mutator.mutateCode(sourceCode);
    return {
      ...mutation,
      baselineResult: null
    };
  }

  const candidates =
    typeof resolved.mutator.listCandidateMutations === "function"
      ? resolved.mutator.listCandidateMutations(sourceCode, 12)
      : [];

  let chosenMutation = candidates[0] || resolved.mutator.mutateCode(sourceCode);
  let baselineResult = null;

  if (chosenMutation.mutated) {
    if (candidates.length > 0) {
      for (const candidate of candidates) {
        const run = await resolved.verifier.runBaseline({
          buggyCode: candidate.mutatedCode,
          baselineTests: testCode,
          timeoutMs: args.timeoutMs
        });
        if (!baselineResult) {
          chosenMutation = candidate;
          baselineResult = run;
        }
        if (!run.passed) {
          chosenMutation = candidate;
          baselineResult = run;
          break;
        }
      }
    } else {
      baselineResult = await resolved.verifier.runBaseline({
        buggyCode: chosenMutation.mutatedCode,
        baselineTests: testCode,
        timeoutMs: args.timeoutMs
      });
    }
  }

  return {
    ...chosenMutation,
    baselineResult
  };
}

function executeNexusRoute(args, resolved) {
  if (typeof args.buggyCode !== "string") {
    throw new Error("flashpoint_nexus_route requires a string `buggyCode` argument.");
  }

  const { servingTier, loraModel } = resolveServingAndLoraArgs(args, resolved);

  const route = resolved.router.routeIncident({
    buggyCode: args.buggyCode,
    baselineTests: args.baselineTests || "",
    stackTrace: args.stackTrace || "",
    routingMode: args.routingMode || "open-weight",
    servingTier,
    loraModel
  });

  const promptTokens = route.complexity?.estimatedPromptTokens || 320;
  const perLaneCompletion = 400;
  const totalCompletionTokens = perLaneCompletion * 3;
  const estimatedLaneCost =
    resolved.catalog.estimateCostUsd(route.lanes.surgical.modelId, promptTokens, perLaneCompletion) +
    resolved.catalog.estimateCostUsd(route.lanes.hardened.modelId, promptTokens, perLaneCompletion) +
    resolved.catalog.estimateCostUsd(route.lanes.adversarial.modelId, promptTokens, perLaneCompletion);

  const costComparison = resolved.catalog.compareAgainstFrontier({
    promptTokens: promptTokens * 3,
    completionTokens: totalCompletionTokens,
    causalCompletionTokens: perLaneCompletion,
    wallMs: 1100,
    causalRounds: 2,
    totalCostUsd: estimatedLaneCost
  });

  return {
    routingMode: route.routingMode,
    servingTier: route.servingTier || servingTier,
    loraAdapter: route.loraAdapter ?? (loraModel || null),
    complexity: route.complexity,
    lanes: route.lanes,
    rationale: route.rationale,
    nexusDecision: route.nexusDecision,
    costComparison
  };
}

/**
 * Handle a single parsed JSON-RPC 2.0 MCP request or notification.
 * Returns `null` for notifications that must not emit a response.
 */
export async function handleMcpRequest(msg, deps = {}) {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    return makeJsonRpcError(null, -32600, "Invalid Request");
  }

  const hasId = Object.prototype.hasOwnProperty.call(msg, "id") && msg.id !== undefined;
  const method = msg.method;

  if (typeof method !== "string" || !method) {
    return hasId ? makeJsonRpcError(msg.id, -32600, "Invalid Request: missing method") : null;
  }

  if (method === "notifications/initialized" || method.startsWith("notifications/")) {
    return hasId ? { jsonrpc: "2.0", id: msg.id, result: {} } : null;
  }

  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id: msg.id ?? null,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {
          tools: {
            listChanged: false
          }
        },
        serverInfo: {
          name: "flashpoint-mcp",
          version: "1.1.0"
        }
      }
    };
  }

  if (method === "ping") {
    return {
      jsonrpc: "2.0",
      id: msg.id ?? null,
      result: {}
    };
  }

  if (method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id: msg.id ?? null,
      result: {
        tools: MCP_TOOLS
      }
    };
  }

  if (method === "tools/call") {
    const params = msg.params && typeof msg.params === "object" ? msg.params : {};
    const toolName = params.name;
    const toolArgs = params.arguments && typeof params.arguments === "object" ? params.arguments : {};

    if (typeof toolName !== "string" || !toolName) {
      return makeJsonRpcError(msg.id, -32602, "Invalid params: missing tool name");
    }

    const knownTool = MCP_TOOLS.find((t) => t.name === toolName);
    if (!knownTool) {
      return makeJsonRpcError(msg.id, -32602, `Unknown tool: ${toolName}`);
    }

    const resolved = resolveDeps(deps);
    try {
      let output;
      if (toolName === "flashpoint_cegis_fix") {
        output = await executeCegisFix(toolArgs, resolved);
      } else if (toolName === "flashpoint_verify_sandbox") {
        output = await executeVerifySandbox(toolArgs, resolved);
      } else if (toolName === "flashpoint_mutate_fault") {
        output = await executeMutateFault(toolArgs, resolved);
      } else if (toolName === "flashpoint_nexus_route") {
        output = executeNexusRoute(toolArgs, resolved);
      }

      if (!hasId) return null;
      return {
        jsonrpc: "2.0",
        id: msg.id,
        result: formatToolResult(output, false)
      };
    } catch (err) {
      if (!hasId) return null;
      return {
        jsonrpc: "2.0",
        id: msg.id,
        result: formatToolResult(err?.message || "Tool execution failed", true)
      };
    }
  }

  if (!hasId) return null;
  return makeJsonRpcError(msg.id, -32601, `Method not found: ${method}`);
}

function encodeMcpFrame(payload, framing) {
  const json = JSON.stringify(payload);
  if (framing === "content-length") {
    const byteLength = Buffer.byteLength(json, "utf8");
    return `Content-Length: ${byteLength}\r\n\r\n${json}`;
  }
  return `${json}\n`;
}

function trimLeadingAsciiWhitespace(buf) {
  let offset = 0;
  while (offset < buf.length) {
    const b = buf[offset];
    if (b === 0x20 || b === 0x09 || b === 0x0d || b === 0x0a) {
      offset += 1;
    } else {
      break;
    }
  }
  return offset > 0 ? buf.subarray(offset) : buf;
}

function findHeaderSeparator(buf) {
  const crlfIdx = buf.indexOf("\r\n\r\n");
  const lfIdx = buf.indexOf("\n\n");
  if (crlfIdx === -1 && lfIdx === -1) return null;
  if (crlfIdx !== -1 && (lfIdx === -1 || crlfIdx < lfIdx)) {
    return { index: crlfIdx, length: 4 };
  }
  return { index: lfIdx, length: 2 };
}

/**
 * Start the stdio JSON-RPC 2.0 MCP server, auto-supporting both newline-delimited
 * JSON-RPC (2024-11-05 stdio) and Content-Length framed JSON-RPC.
 */
export function startMcpServer({
  stdin = process.stdin,
  stdout = process.stdout,
  stderr = process.stderr,
  deps = {}
} = {}) {
  let buffer = Buffer.alloc(0);
  let stdinEnded = false;
  let processingChain = Promise.resolve();

  function enqueueMessage(rawJson, framing) {
    processingChain = processingChain.then(async () => {
      let parsed;
      try {
        parsed = JSON.parse(rawJson);
      } catch {
        const errResp = makeJsonRpcError(null, -32700, "Parse error");
        stdout.write(encodeMcpFrame(errResp, framing));
        return;
      }

      try {
        const response = await handleMcpRequest(parsed, deps);
        if (response) {
          stdout.write(encodeMcpFrame(response, framing));
        }
      } catch (err) {
        stderr?.write?.(`[flashpoint-mcp] internal error: ${err?.message || err}\n`);
      }
    });
  }

  function drainBuffer() {
    while (buffer.length > 0) {
      buffer = trimLeadingAsciiWhitespace(buffer);
      if (buffer.length === 0) break;

      const head = buffer.subarray(0, 16).toString("latin1").toLowerCase();
      if ("content-length:".startsWith(head) && buffer.length < 15 && !stdinEnded) {
        break;
      }

      if (head.startsWith("content-length:")) {
        const sep = findHeaderSeparator(buffer);
        if (!sep) {
          if (stdinEnded) {
            buffer = Buffer.alloc(0);
          }
          break;
        }

        const headerText = buffer.subarray(0, sep.index).toString("latin1");
        const match = headerText.match(/content-length:\s*(\d+)/i);
        if (!match) {
          const errResp = makeJsonRpcError(null, -32700, "Invalid Content-Length header");
          stdout.write(encodeMcpFrame(errResp, "content-length"));
          buffer = buffer.subarray(sep.index + sep.length);
          continue;
        }

        const contentLength = Number(match[1]);
        const bodyStart = sep.index + sep.length;
        const frameEnd = bodyStart + contentLength;
        if (buffer.length < frameEnd) {
          if (stdinEnded) {
            buffer = Buffer.alloc(0);
          }
          break;
        }

        const bodyJson = buffer.subarray(bodyStart, frameEnd).toString("utf8");
        buffer = buffer.subarray(frameEnd);
        enqueueMessage(bodyJson, "content-length");
        continue;
      }

      const nlIdx = buffer.indexOf(0x0a);
      if (nlIdx === -1) {
        if (!stdinEnded) break;
        const remaining = buffer.toString("utf8").trim();
        buffer = Buffer.alloc(0);
        if (remaining) {
          enqueueMessage(remaining, "ndjson");
        }
        break;
      }

      const line = buffer.subarray(0, nlIdx).toString("utf8").replace(/\r$/, "").trim();
      buffer = buffer.subarray(nlIdx + 1);
      if (line) {
        enqueueMessage(line, "ndjson");
      }
    }
  }

  return new Promise((resolve, reject) => {
    const onData = (chunk) => {
      const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, "utf8");
      buffer = Buffer.concat([buffer, bufChunk]);
      drainBuffer();
    };

    const onEnd = () => {
      stdinEnded = true;
      drainBuffer();
      processingChain.then(resolve, reject);
    };

    const onError = (err) => {
      reject(err);
    };

    stdin.on("data", onData);
    stdin.on("end", onEnd);
    stdin.on("error", onError);
    if (typeof stdin.resume === "function") {
      stdin.resume();
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startMcpServer().catch((err) => {
    process.stderr.write(`[flashpoint-mcp] fatal error: ${err?.message || err}\n`);
    process.exit(1);
  });
}

import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { verifyVerificationAttestation } from "./nexus/attestation.mjs";
import {
  FIREWORKS_DEFAULT_BASE_URL,
  VIRTUAL_GATEWAY_MODELS,
  listModels
} from "./nexus/catalog.mjs";
import { parseCandidatePayload, pingFireworksKey } from "./nexus/client.mjs";
import { generateNexusConfigs } from "./nexus/exporter.mjs";
import { generateIncidentPostmortem } from "./nexus/postmortem.mjs";
import { runSpeculativeRace } from "./nexus/racer.mjs";
import { routeIncident } from "./nexus/router.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PUBLIC_DIR = path.resolve(__dirname, "../public");

const MIME_TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8"
});

const EXPOSE_HEADERS = [
  "x-flashpoint-winner-model",
  "x-flashpoint-cegis-rounds",
  "x-flashpoint-tests-passed",
  "x-flashpoint-tok-per-sec",
  "x-flashpoint-cost-saved-pct",
  "x-flashpoint-execution-mode",
  "x-flashpoint-fallback-reason",
  "x-flashpoint-serving-tier",
  "x-flashpoint-lora-adapter",
  "x-flashpoint-attestation-sha256"
].join(", ");

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-Fireworks-Api-Key, x-api-key, anthropic-version, x-anthropic-api-key, x-openai-api-key"
  );
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Expose-Headers", EXPOSE_HEADERS);
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  setCorsHeaders(res);
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function writeSseEvent(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

async function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error("Request body too large"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("Invalid JSON request body"), { statusCode: 400 }));
      }
    });
    req.on("error", (err) => reject(err));
  });
}

function getRequestOrigin(req, fallbackPort) {
  const host = req.headers.host || `localhost:${fallbackPort}`;
  const proto = req.headers["x-forwarded-proto"] === "https" ? "https" : "http";
  return `${proto}://${host}`;
}

function normalizeKeyToken(raw) {
  if (typeof raw !== "string") return "";
  const token = raw.trim();
  if (!token) return "";
  if (token === "demo-replay" || token === "replay") return "__FORCE_REPLAY__";
  return token;
}

function extractApiKeyFromHeaders(req, bodyKey = "") {
  const fromBody = normalizeKeyToken(bodyKey == null ? "" : String(bodyKey));
  if (fromBody) {
    return fromBody;
  }
  const xApiKey = normalizeKeyToken(req.headers["x-api-key"]);
  if (xApiKey) {
    return xApiKey;
  }
  const fwHeader = normalizeKeyToken(req.headers["x-fireworks-api-key"]);
  if (fwHeader) {
    return fwHeader;
  }
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return normalizeKeyToken(auth.slice(7));
  }
  return "";
}

function extractMessageContentText(content) {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && part.type === "text" && typeof part.text === "string") {
          return part.text;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function normalizeCodeForComparison(value) {
  return String(value ?? "").replace(/\r\n/g, "\n");
}

function isCodeModifiedFromScenario(scenario, buggyCode, baselineTests) {
  if (!scenario) return false;
  if (
    buggyCode != null &&
    normalizeCodeForComparison(buggyCode) !== normalizeCodeForComparison(scenario.buggyCode)
  ) {
    return true;
  }
  if (
    baselineTests != null &&
    normalizeCodeForComparison(baselineTests) !==
      normalizeCodeForComparison(scenario.baselineTests)
  ) {
    return true;
  }
  return false;
}

function resolveGatewayScenario(messages = [], flashpointMeta = {}, scenariosMod, systemText = "") {
  const allScenarios =
    typeof scenariosMod.listScenarios === "function"
      ? scenariosMod.listScenarios()
      : Array.isArray(scenariosMod.SCENARIOS)
        ? scenariosMod.SCENARIOS
        : [];

  if (flashpointMeta?.scenarioId && typeof scenariosMod.getScenarioById === "function") {
    const found = scenariosMod.getScenarioById(flashpointMeta.scenarioId);
    if (found) return found;
  }

  const combinedText = [
    extractMessageContentText(systemText),
    ...(Array.isArray(messages) ? messages.map((m) => extractMessageContentText(m?.content)) : [])
  ]
    .filter(Boolean)
    .join("\n");

  for (const s of allScenarios) {
    if (s?.id && combinedText.includes(s.id)) {
      return typeof scenariosMod.getScenarioById === "function"
        ? scenariosMod.getScenarioById(s.id) || s
        : s;
    }
  }

  if (typeof scenariosMod.getScenarioById === "function") {
    return (
      scenariosMod.getScenarioById("webhook-idempotency") ||
      allScenarios[0] ||
      null
    );
  }
  return allScenarios[0] || null;
}

function buildFlashpointHeaders(raceResult) {
  const winner = raceResult.winner || {};
  const metrics = raceResult.summaryMetrics || {};
  const headers = {
    "x-flashpoint-winner-model": String(winner.apiModel || winner.modelId || "unknown"),
    "x-flashpoint-cegis-rounds": String(raceResult.cegisRoundsUsed ?? 1),
    "x-flashpoint-tests-passed": `${winner.totalTestsPassed ?? 0}/${winner.totalTestsRun ?? 0}`,
    "x-flashpoint-tok-per-sec": String(winner.tokPerSec ?? metrics.peakTokPerSec ?? 0),
    "x-flashpoint-cost-saved-pct": String(metrics.costSavedPct ?? 0),
    "x-flashpoint-execution-mode": String(raceResult.executionMode || "replay"),
    "x-flashpoint-serving-tier": String(raceResult.servingTier || "ultrafast"),
    "x-flashpoint-attestation-sha256": String(raceResult.attestation?.digests?.bundleSha256 || "")
  };
  if (raceResult.loraAdapter) {
    headers["x-flashpoint-lora-adapter"] = String(raceResult.loraAdapter);
  }
  if (Array.isArray(raceResult.fallbackReasons) && raceResult.fallbackReasons.length > 0) {
    headers["x-flashpoint-fallback-reason"] = String(raceResult.fallbackReasons[0])
      .replace(/[\r\n]+/g, " ")
      .slice(0, 240);
  }
  return headers;
}

function buildFlashpointMeta(raceResult) {
  const winner = raceResult.winner || {};
  const metrics = raceResult.summaryMetrics || {};
  return {
    scenarioId: raceResult.scenarioId,
    routingMode: raceResult.routingMode,
    servingTier: raceResult.servingTier || "ultrafast",
    loraAdapter: raceResult.loraAdapter || null,
    executionMode: raceResult.executionMode,
    liveFallback: Boolean(raceResult.liveFallback),
    ...(Array.isArray(raceResult.fallbackReasons) && raceResult.fallbackReasons.length > 0
      ? { fallbackReasons: raceResult.fallbackReasons }
      : {}),
    cegisRoundsUsed: raceResult.cegisRoundsUsed,
    counterexamplesCaught: raceResult.counterexamplesCaught,
    winnerModel: winner.modelId,
    winnerStrategy: winner.strategy,
    summaryMetrics: metrics,
    attestation: raceResult.attestation
  };
}

function resolveServingAndLoraOptions(body = {}, requestedModel = "") {
  const flashpointMeta =
    body.flashpoint && typeof body.flashpoint === "object" ? body.flashpoint : {};
  const bodyCreds =
    body.credentials && typeof body.credentials === "object" ? body.credentials : {};

  const servingTier =
    flashpointMeta.servingTier === "spot" ||
    body.servingTier === "spot" ||
    requestedModel === "flashpoint/cegis-spot" ||
    requestedModel.endsWith("-us-spot")
      ? "spot"
      : "ultrafast";

  const loraModel = String(
    body.loraModel ||
      flashpointMeta.loraModel ||
      bodyCreds.loraModel ||
      process.env.FIREWORKS_LORA_ADAPTER ||
      ""
  ).trim();

  return { servingTier, loraModel };
}

function resolveGatewayCredentials(req, bodyCreds = {}, fallbackKey = "") {
  const headerKey = extractApiKeyFromHeaders(req, fallbackKey);
  const apiKey =
    headerKey === "__FORCE_REPLAY__"
      ? ""
      : headerKey || String(process.env.FIREWORKS_API_KEY || "").trim();

  return {
    forceReplay: headerKey === "__FORCE_REPLAY__",
    credentials: {
      apiKey,
      anthropicApiKey:
        bodyCreds.anthropicApiKey ||
        req.headers["x-anthropic-api-key"] ||
        process.env.ANTHROPIC_API_KEY ||
        "",
      openaiApiKey:
        bodyCreds.openaiApiKey ||
        req.headers["x-openai-api-key"] ||
        process.env.OPENAI_API_KEY ||
        "",
      baseUrl:
        bodyCreds.baseUrl ||
        process.env.FIREWORKS_BASE_URL ||
        FIREWORKS_DEFAULT_BASE_URL
    }
  };
}

function formatGatewayAssistantContent(result) {
  const winner = result.winner || {};
  const metrics = result.summaryMetrics || {};
  const lines = [
    `Verified patch selected via ${result.cegisRoundsUsed}-round CEGIS (${result.executionMode} mode, ${result.routingMode} routing).`,
    "",
    `- Winner: ${winner.modelId} (${winner.label || winner.strategy})`,
    `- Tests passed: ${winner.totalTestsPassed}/${winner.totalTestsRun}`,
    `- Counterexamples caught: ${result.counterexamplesCaught}`,
    `- Peak throughput: ${metrics.peakTokPerSec} tok/s | Wall clock: ${metrics.wallMs} ms (${metrics.speedupFactor}x vs 45 tok/s baseline)`,
    `- Estimated cost: $${metrics.totalCostUsd} (saved ${metrics.costSavedPct}% vs $${metrics.frontierCostUsd})`,
    "",
    "### Unified Diff",
    "```diff",
    winner.diff?.unifiedDiff || "(no diff)",
    "```",
    "",
    "### Verified Module (`target.mjs`)",
    "```js",
    winner.patchedCode || "",
    "```"
  ];
  return lines.join("\n");
}

async function serveStaticAsset(reqPath, publicDir, res) {
  const decoded = decodeURIComponent(reqPath.split("?")[0]);
  const relative = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  const resolved = path.resolve(publicDir, relative);

  // Path traversal guard
  if (resolved !== publicDir && !resolved.startsWith(publicDir + path.sep)) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }

  try {
    let targetPath = resolved;
    const stat = await fs.stat(targetPath);
    if (stat.isDirectory()) {
      targetPath = path.join(targetPath, "index.html");
    }
    const content = await fs.readFile(targetPath);
    const ext = path.extname(targetPath).toLowerCase();
    const mimeType = MIME_TYPES[ext] || "application/octet-stream";

    setCorsHeaders(res);
    res.writeHead(200, {
      "Content-Type": mimeType,
      "Content-Length": content.length,
      "Cache-Control": "no-cache, must-revalidate"
    });
    res.end(content);
  } catch {
    sendJson(res, 404, { error: "Not found" });
  }
}

/**
 * Create the Flashpoint HTTP, SSE, static workbench, and OpenAI /v1 gateway server.
 */
export function createAppServer({
  port = 4310,
  scenariosModule = null,
  verifierModule = null,
  mutatorModule = null,
  publicDir = DEFAULT_PUBLIC_DIR
} = {}) {
  let cachedScenarios = scenariosModule;
  let cachedVerifier = verifierModule;
  let cachedMutator = mutatorModule;

  async function getScenarios() {
    if (!cachedScenarios) {
      cachedScenarios = await import("./scenarios/index.mjs");
    }
    return cachedScenarios;
  }

  async function getVerifier() {
    if (!cachedVerifier) {
      cachedVerifier = await import("./sandbox/verifier.mjs");
    }
    return cachedVerifier;
  }

  async function getMutator() {
    if (!cachedMutator) {
      cachedMutator = await import("./sandbox/mutator.mjs");
    }
    return cachedMutator;
  }

  async function executeGatewayRace(req, body, defaultModel) {
    const [scenariosMod, verifierMod] = await Promise.all([getScenarios(), getVerifier()]);
    const requestedModel = String(body.model || defaultModel);
    const flashpointMeta = body.flashpoint && typeof body.flashpoint === "object" ? body.flashpoint : {};
    const routingMode =
      flashpointMeta.routingMode === "nexus-auto" ||
      requestedModel === "flashpoint/nexus-auto" ||
      requestedModel === "auto"
        ? "nexus-auto"
        : "open-weight";
    const { servingTier, loraModel } = resolveServingAndLoraOptions(body, requestedModel);

    const messages = Array.isArray(body.messages) ? body.messages : [];
    const userText = [
      extractMessageContentText(body.system),
      ...messages.map((m) => extractMessageContentText(m?.content))
    ]
      .filter(Boolean)
      .join("\n");

    const extractedBlocks = parseCandidatePayload(userText);
    const hasMessageExtractedBlocks = Boolean(
      extractedBlocks.patchedCode && extractedBlocks.adversarialTests
    );
    const requestedScenarioId =
      typeof flashpointMeta.scenarioId === "string" ? flashpointMeta.scenarioId.trim() : "";

    let scenario = null;
    let matchedScenario = null;
    let scenarioId = "custom";

    if (requestedScenarioId === "custom") {
      scenario = null;
      scenarioId = "custom";
    } else if (requestedScenarioId) {
      const resolvedScenario =
        typeof scenariosMod.getScenarioById === "function"
          ? scenariosMod.getScenarioById(requestedScenarioId)
          : resolveGatewayScenario(messages, flashpointMeta, scenariosMod, body.system);

      if (resolvedScenario) {
        matchedScenario = resolvedScenario;
        if (
          isCodeModifiedFromScenario(
            resolvedScenario,
            flashpointMeta.buggyCode,
            flashpointMeta.baselineTests
          )
        ) {
          scenario = null;
          scenarioId = `${resolvedScenario.id}-modified`;
        } else {
          scenario = resolvedScenario;
          scenarioId = resolvedScenario.id;
        }
      } else if (
        hasMessageExtractedBlocks ||
        (flashpointMeta.buggyCode && flashpointMeta.baselineTests)
      ) {
        scenario = null;
        scenarioId = requestedScenarioId;
      } else {
        const fallbackScenario = resolveGatewayScenario(
          messages,
          flashpointMeta,
          scenariosMod,
          body.system
        );
        matchedScenario = fallbackScenario || null;
        if (
          fallbackScenario &&
          !isCodeModifiedFromScenario(
            fallbackScenario,
            flashpointMeta.buggyCode,
            flashpointMeta.baselineTests
          )
        ) {
          scenario = fallbackScenario;
          scenarioId = fallbackScenario.id;
        } else {
          scenario = null;
          scenarioId = requestedScenarioId;
        }
      }
    } else if (
      hasMessageExtractedBlocks ||
      (flashpointMeta.buggyCode && flashpointMeta.baselineTests)
    ) {
      scenario = null;
      scenarioId = "custom";
    } else {
      const resolvedScenario = resolveGatewayScenario(
        messages,
        flashpointMeta,
        scenariosMod,
        body.system
      );
      matchedScenario = resolvedScenario || null;
      if (
        resolvedScenario &&
        isCodeModifiedFromScenario(
          resolvedScenario,
          flashpointMeta.buggyCode,
          flashpointMeta.baselineTests
        )
      ) {
        scenario = null;
        scenarioId = `${resolvedScenario.id}-modified`;
      } else {
        scenario = resolvedScenario;
        scenarioId = resolvedScenario?.id || "custom";
      }
    }

    const buggyCode =
      flashpointMeta.buggyCode ??
      (scenario
        ? undefined
        : extractedBlocks.patchedCode || matchedScenario?.buggyCode || undefined);
    const baselineTests =
      flashpointMeta.baselineTests ??
      (scenario
        ? undefined
        : extractedBlocks.adversarialTests || matchedScenario?.baselineTests || undefined);

    const bodyCreds =
      body.credentials && typeof body.credentials === "object" ? body.credentials : {};
    const { forceReplay, credentials } = resolveGatewayCredentials(
      req,
      {
        ...bodyCreds,
        baseUrl: body.baseUrl || bodyCreds.baseUrl || flashpointMeta.baseUrl
      },
      flashpointMeta.apiKey ?? body.apiKey ?? bodyCreds.apiKey
    );

    const raceResult = await runSpeculativeRace({
      scenario,
      scenarioId,
      buggyCode,
      baselineTests,
      stackTrace: flashpointMeta.stackTrace ?? matchedScenario?.stackTrace,
      routingMode,
      servingTier,
      loraModel,
      executionMode: forceReplay ? "replay" : flashpointMeta.executionMode || "auto",
      credentials,
      verifier: verifierMod,
      gatewayOrigin: getRequestOrigin(req, port)
    });

    const metrics = raceResult.summaryMetrics || {};
    const assistantContent = formatGatewayAssistantContent(raceResult);
    const promptTokens = raceResult.lanes.reduce((sum, l) => sum + (l.promptTokens || 0), 0);
    const completionTokens = metrics.totalTokens || 0;

    return {
      requestedModel,
      raceResult,
      flashpointHeaders: buildFlashpointHeaders(raceResult),
      flashpointSummary: buildFlashpointMeta(raceResult),
      assistantContent,
      promptTokens,
      completionTokens
    };
  }

  const server = http.createServer(async (req, res) => {
    const method = (req.method || "GET").toUpperCase();
    const urlObj = new URL(req.url || "/", `http://${req.headers.host || `localhost:${port}`}`);
    const pathname = urlObj.pathname;

    if (method === "OPTIONS") {
      setCorsHeaders(res);
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      // 1. Health endpoint
      if (method === "GET" && pathname === "/api/health") {
        const hasServerKey = Boolean(String(process.env.FIREWORKS_API_KEY || "").trim());
        sendJson(res, 200, {
          ok: true,
          service: "flashpoint-nexus",
          hasServerKey,
          executionMode: hasServerKey ? "live" : "replay",
          baseUrl: process.env.FIREWORKS_BASE_URL || FIREWORKS_DEFAULT_BASE_URL,
          virtualModels: VIRTUAL_GATEWAY_MODELS,
          timestamp: new Date().toISOString()
        });
        return;
      }

      // 2. Scenarios list & single scenario lookup
      if (method === "GET" && pathname === "/api/scenarios") {
        const scenariosMod = await getScenarios();
        const rawList =
          typeof scenariosMod.listScenarios === "function"
            ? scenariosMod.listScenarios()
            : scenariosMod.SCENARIOS || [];
        const scenarios = rawList.map((item) => {
          if (item.buggyCode && item.baselineTests) return item;
          if (typeof scenariosMod.getScenarioById === "function") {
            return scenariosMod.getScenarioById(item.id) || item;
          }
          return item;
        });
        sendJson(res, 200, { scenarios });
        return;
      }

      if (method === "GET" && pathname.startsWith("/api/scenarios/")) {
        const id = decodeURIComponent(pathname.slice("/api/scenarios/".length));
        const scenariosMod = await getScenarios();
        const scenario =
          typeof scenariosMod.getScenarioById === "function"
            ? scenariosMod.getScenarioById(id)
            : (scenariosMod.SCENARIOS || []).find((s) => s.id === id) || null;
        if (!scenario) {
          sendJson(res, 404, { error: `Scenario not found: ${id}` });
          return;
        }
        sendJson(res, 200, { scenario });
        return;
      }

      // 3. Fireworks key verification ping
      if (method === "POST" && pathname === "/api/nexus/ping") {
        const body = await readJsonBody(req);
        const extracted = extractApiKeyFromHeaders(req, body.apiKey);
        const apiKey =
          extracted && extracted !== "__FORCE_REPLAY__"
            ? extracted
            : String(process.env.FIREWORKS_API_KEY || "").trim();
        const result = await pingFireworksKey({
          apiKey,
          baseUrl: body.baseUrl || process.env.FIREWORKS_BASE_URL || FIREWORKS_DEFAULT_BASE_URL
        });
        sendJson(res, 200, result);
        return;
      }

      // 4. Nexus CLI & Gateway Config Exporter
      if (method === "POST" && pathname === "/api/nexus/config") {
        const body = await readJsonBody(req);
        const { servingTier, loraModel } = resolveServingAndLoraOptions(body);
        const config = generateNexusConfigs({
          routingMode: body.routingMode || "open-weight",
          servingTier,
          loraModel,
          preferredModel: body.preferredModel || "deepseek-v4p1-flash-1017-ultrafast",
          gatewayOrigin: body.gatewayOrigin || getRequestOrigin(req, port)
        });
        sendJson(res, 200, config);
        return;
      }

      // 4b. Nexus Router Intelligence Preview
      if (method === "POST" && pathname === "/api/nexus/route") {
        const body = await readJsonBody(req);
        const { servingTier, loraModel } = resolveServingAndLoraOptions(body);
        const route = routeIncident({
          buggyCode: body.buggyCode ?? "",
          baselineTests: body.baselineTests ?? "",
          stackTrace: body.stackTrace ?? "",
          routingMode: body.routingMode || "open-weight",
          servingTier,
          loraModel
        });
        sendJson(res, 200, route);
        return;
      }

      // 4c. Cryptographic SHA-256 Attestation Verifier & Postmortem Formatter
      if (method === "POST" && pathname === "/api/attestation/verify") {
        const body = await readJsonBody(req);
        const receipt = body.attestation ?? body.receipt;
        if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
          sendJson(res, 400, {
            valid: false,
            error: "Request body must provide an `attestation` (or `receipt`) JSON object."
          });
          return;
        }
        const verification = verifyVerificationAttestation(receipt, {
          buggyCode: body.buggyCode,
          baselineTests: body.baselineTests,
          patchedCode: body.patchedCode !== undefined ? body.patchedCode : body.verifiedPatch
        });
        sendJson(res, 200, verification);
        return;
      }

      if (method === "POST" && pathname === "/api/postmortem") {
        const body = await readJsonBody(req);
        const racePayload = body.raceResult && typeof body.raceResult === "object" ? body.raceResult : body;
        const markdown = generateIncidentPostmortem(racePayload, { title: body.title });
        sendJson(res, 200, { markdown });
        return;
      }

      // 5. Isolated Sandbox Baseline Runner
      if (method === "POST" && pathname === "/api/sandbox/run") {
        const body = await readJsonBody(req);
        const verifierMod = await getVerifier();
        const result = await verifierMod.runBaseline({
          buggyCode: body.code ?? body.buggyCode ?? "",
          baselineTests: body.testCode ?? body.baselineTests ?? "",
          timeoutMs: body.timeoutMs
        });
        sendJson(res, 200, result);
        return;
      }

      // 6. Live Fault Mutator + immediate TAP verification
      if (method === "POST" && pathname === "/api/sandbox/mutate") {
        const body = await readJsonBody(req);
        const mutatorMod = await getMutator();
        const sourceCode = body.code ?? body.sourceCode ?? "";
        const testCode = body.testCode ?? body.baselineTests ?? "";

        const candidates =
          typeof mutatorMod.listCandidateMutations === "function"
            ? mutatorMod.listCandidateMutations(sourceCode, 12)
            : [];
        let chosenMutation = candidates[0] || mutatorMod.mutateCode(sourceCode);
        let baselineResult = null;

        if (chosenMutation.mutated && testCode) {
          const verifierMod = await getVerifier();
          if (candidates.length > 0) {
            for (const candidate of candidates) {
              const run = await verifierMod.runBaseline({
                buggyCode: candidate.mutatedCode,
                baselineTests: testCode,
                timeoutMs: body.timeoutMs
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
            baselineResult = await verifierMod.runBaseline({
              buggyCode: chosenMutation.mutatedCode,
              baselineTests: testCode,
              timeoutMs: body.timeoutMs
            });
          }
        }

        sendJson(res, 200, {
          ...chosenMutation,
          baselineResult
        });
        return;
      }

      // 7. 2-Round CEGIS Race SSE Stream
      if (method === "POST" && pathname === "/api/race") {
        const body = await readJsonBody(req);
        const [scenariosMod, verifierMod] = await Promise.all([getScenarios(), getVerifier()]);
        const matchedScenario =
          body.scenarioId && typeof scenariosMod.getScenarioById === "function"
            ? scenariosMod.getScenarioById(body.scenarioId)
            : null;
        const scenarioModified = isCodeModifiedFromScenario(
          matchedScenario,
          body.buggyCode,
          body.baselineTests
        );
        const scenario = scenarioModified ? null : matchedScenario;
        const scenarioId = scenarioModified
          ? `${matchedScenario.id}-modified`
          : matchedScenario?.id || body.scenarioId || "custom";

        const bodyCreds = body.credentials && typeof body.credentials === "object" ? body.credentials : {};
        const headerKey = extractApiKeyFromHeaders(req, body.apiKey ?? bodyCreds.apiKey);
        const apiKey =
          headerKey === "__FORCE_REPLAY__"
            ? ""
            : headerKey || String(process.env.FIREWORKS_API_KEY || "").trim();

        setCorsHeaders(res);
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no"
        });
        res.flushHeaders?.();

        let closed = false;
        req.on("close", () => {
          closed = true;
        });

        const { servingTier, loraModel } = resolveServingAndLoraOptions(body);

        try {
          await runSpeculativeRace({
            scenario,
            scenarioId,
            buggyCode: body.buggyCode ?? matchedScenario?.buggyCode,
            baselineTests: body.baselineTests ?? matchedScenario?.baselineTests,
            stackTrace: body.stackTrace ?? matchedScenario?.stackTrace,
            routingMode: body.routingMode || "open-weight",
            servingTier,
            loraModel,
            executionMode: headerKey === "__FORCE_REPLAY__" ? "replay" : body.executionMode || "auto",
            credentials: {
              apiKey,
              anthropicApiKey:
                body.anthropicApiKey ||
                bodyCreds.anthropicApiKey ||
                req.headers["x-anthropic-api-key"] ||
                process.env.ANTHROPIC_API_KEY ||
                "",
              openaiApiKey:
                body.openaiApiKey ||
                bodyCreds.openaiApiKey ||
                req.headers["x-openai-api-key"] ||
                process.env.OPENAI_API_KEY ||
                "",
              baseUrl:
                body.baseUrl ||
                bodyCreds.baseUrl ||
                process.env.FIREWORKS_BASE_URL ||
                FIREWORKS_DEFAULT_BASE_URL
            },
            verifier: verifierMod,
            gatewayOrigin: getRequestOrigin(req, port),
            onEvent: (event, data) => {
              if (!closed) {
                writeSseEvent(res, event, data);
              }
            }
          });
        } catch (err) {
          if (!closed) {
            writeSseEvent(res, "error", { message: err?.message || "Race failed" });
          }
        } finally {
          if (!res.writableEnded) {
            res.end();
          }
        }
        return;
      }

      // 7b. Live 5-Scenario Fleet Sweep SSE (/api/benchmark)
      if (method === "POST" && pathname === "/api/benchmark") {
        const body = await readJsonBody(req);
        const [scenariosMod, verifierMod] = await Promise.all([getScenarios(), getVerifier()]);
        const rawList =
          typeof scenariosMod.listScenarios === "function"
            ? scenariosMod.listScenarios()
            : scenariosMod.SCENARIOS || [];
        const scenarios = rawList.map((item) => {
          if (item.candidates && item.buggyCode && item.baselineTests) return item;
          if (typeof scenariosMod.getScenarioById === "function") {
            return scenariosMod.getScenarioById(item.id) || item;
          }
          return item;
        });

        const bodyCreds = body.credentials && typeof body.credentials === "object" ? body.credentials : {};
        const { forceReplay, credentials } = resolveGatewayCredentials(
          req,
          {
            anthropicApiKey: body.anthropicApiKey || bodyCreds.anthropicApiKey,
            openaiApiKey: body.openaiApiKey || bodyCreds.openaiApiKey,
            baseUrl: body.baseUrl || bodyCreds.baseUrl
          },
          body.apiKey ?? bodyCreds.apiKey
        );

        const routingMode = body.routingMode === "nexus-auto" ? "nexus-auto" : "open-weight";
        const { servingTier, loraModel } = resolveServingAndLoraOptions(body);
        const requestedExecutionMode = forceReplay ? "replay" : body.executionMode || "auto";
        const suiteExecutionMode =
          requestedExecutionMode === "replay" ? "replay" : credentials.apiKey ? "live" : "replay";

        setCorsHeaders(res);
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no"
        });
        res.flushHeaders?.();

        let closed = false;
        req.on("close", () => {
          closed = true;
        });

        try {
          writeSseEvent(res, "suite_start", {
            totalScenarios: scenarios.length,
            routingMode,
            servingTier,
            loraAdapter: loraModel || null,
            executionMode: suiteExecutionMode
          });

          const results = [];
          const gatewayOrigin = getRequestOrigin(req, port);

          for (let i = 0; i < scenarios.length; i += 1) {
            if (closed) break;
            const scenario = scenarios[i];

            writeSseEvent(res, "scenario_start", {
              index: i,
              totalScenarios: scenarios.length,
              scenarioId: scenario.id,
              title: scenario.title,
              domain: scenario.domain
            });

            const raceResult = await runSpeculativeRace({
              scenario,
              routingMode,
              servingTier,
              loraModel,
              executionMode: requestedExecutionMode,
              credentials,
              verifier: verifierMod,
              gatewayOrigin
            });

            const winner = raceResult.winner || {};
            const metrics = raceResult.summaryMetrics || {};
            const scenarioResult = {
              scenarioId: scenario.id,
              title: scenario.title,
              domain: scenario.domain,
              servingTier,
              routingMode,
              executionMode: raceResult.executionMode || suiteExecutionMode,
              winnerStrategy: winner.strategy || null,
              winnerModelId: winner.modelId || null,
              cegisRoundsUsed: raceResult.cegisRoundsUsed,
              counterexamplesCaught: raceResult.counterexamplesCaught,
              testsPassed: winner.totalTestsPassed ?? 0,
              testsRun: winner.totalTestsRun ?? 0,
              passedAll: Boolean(winner.passedAll),
              wallMs: metrics.wallMs ?? 0,
              legacyWallMs: metrics.legacyWallMs ?? 0,
              speedupFactor: metrics.speedupFactor ?? 0,
              peakTokPerSec: metrics.peakTokPerSec ?? 0,
              totalCostUsd: metrics.totalCostUsd ?? 0,
              frontierCostUsd: metrics.frontierCostUsd ?? 0,
              costSavedPct: metrics.costSavedPct ?? 0,
              attestationSha256: raceResult.attestation?.digests?.bundleSha256 || ""
            };

            results.push(scenarioResult);
            if (!closed) {
              writeSseEvent(res, "scenario_complete", scenarioResult);
            }
          }

          if (!closed) {
            const totalWallMs = results.reduce((sum, r) => sum + (r.wallMs || 0), 0);
            const totalLegacyWallMs = results.reduce((sum, r) => sum + (r.legacyWallMs || 0), 0);
            const totalCostUsd = Number(
              results.reduce((sum, r) => sum + (r.totalCostUsd || 0), 0).toFixed(6)
            );
            const totalFrontierCostUsd = Number(
              results.reduce((sum, r) => sum + (r.frontierCostUsd || 0), 0).toFixed(6)
            );
            const aggregate = {
              totalScenarios: results.length,
              passedScenarios: results.filter((r) => r.passedAll).length,
              testsPassed: results.reduce((sum, r) => sum + (r.testsPassed || 0), 0),
              testsRun: results.reduce((sum, r) => sum + (r.testsRun || 0), 0),
              totalCegisRounds: results.reduce((sum, r) => sum + (r.cegisRoundsUsed || 0), 0),
              totalCounterexamplesCaught: results.reduce(
                (sum, r) => sum + (r.counterexamplesCaught || 0),
                0
              ),
              totalWallMs,
              totalLegacyWallMs,
              speedupFactor:
                totalWallMs > 0 ? Number((totalLegacyWallMs / totalWallMs).toFixed(2)) : 0,
              peakTokPerSec: Math.max(0, ...results.map((r) => r.peakTokPerSec || 0)),
              totalCostUsd,
              totalFrontierCostUsd,
              costSavedPct:
                totalFrontierCostUsd > 0
                  ? Number(
                      (((totalFrontierCostUsd - totalCostUsd) / totalFrontierCostUsd) * 100).toFixed(
                        2
                      )
                    )
                  : 0
            };

            writeSseEvent(res, "suite_complete", {
              aggregate: {
                ...aggregate,
                servingTier,
                routingMode,
                executionMode: suiteExecutionMode
              },
              results,
              servingTier,
              routingMode,
              executionMode: suiteExecutionMode
            });
          }
        } catch (err) {
          if (!closed) {
            writeSseEvent(res, "error", { message: err?.message || "Benchmark sweep failed" });
          }
        } finally {
          if (!res.writableEnded) {
            res.end();
          }
        }
        return;
      }

      // 8. OpenAI-Compatible Models List
      if (method === "GET" && pathname === "/v1/models") {
        const created = 1765843200;
        const virtualEntries = VIRTUAL_GATEWAY_MODELS.map((vm) => ({
          id: vm.id,
          object: "model",
          created,
          owned_by: "flashpoint",
          routing_mode: vm.routingMode,
          serving_tier: vm.servingTier || "ultrafast",
          description: vm.description
        }));

        const catalogEntries = listModels({ includeSpot: true }).map((m) => ({
          id: m.id,
          object: "model",
          created,
          owned_by: m.provider.toLowerCase().replace(/\s+/g, "-"),
          api_model: m.apiModel,
          serving_tier: m.servingTier || "ultrafast",
          open_weight: m.openWeight,
          target_tok_per_sec: m.targetTokPerSec
        }));

        sendJson(res, 200, {
          object: "list",
          data: [...virtualEntries, ...catalogEntries]
        });
        return;
      }

      // 9. OpenAI-Compatible Verification Gateway (/v1/chat/completions)
      if (method === "POST" && pathname === "/v1/chat/completions") {
        const body = await readJsonBody(req);
        const {
          requestedModel,
          flashpointHeaders,
          flashpointSummary,
          assistantContent,
          promptTokens,
          completionTokens
        } = await executeGatewayRace(req, body, "flashpoint/cegis-ultrafast");

        const completionId = `chatcmpl-flashpoint-${Date.now().toString(36)}`;
        const created = Math.floor(Date.now() / 1000);

        if (body.stream === true) {
          setCorsHeaders(res);
          for (const [k, v] of Object.entries(flashpointHeaders)) {
            res.setHeader(k, v);
          }
          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive"
          });

          const chunkSize = 180;
          for (let i = 0; i < assistantContent.length; i += chunkSize) {
            const deltaText = assistantContent.slice(i, i + chunkSize);
            const chunkPayload = {
              id: completionId,
              object: "chat.completion.chunk",
              created,
              model: requestedModel,
              choices: [
                {
                  index: 0,
                  delta: i === 0 ? { role: "assistant", content: deltaText } : { content: deltaText },
                  finish_reason: null
                }
              ]
            };
            res.write(`data: ${JSON.stringify(chunkPayload)}\n\n`);
          }

          const finalChunk = {
            id: completionId,
            object: "chat.completion.chunk",
            created,
            model: requestedModel,
            choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            usage: {
              prompt_tokens: promptTokens,
              completion_tokens: completionTokens,
              total_tokens: promptTokens + completionTokens
            }
          };
          res.write(`data: ${JSON.stringify(finalChunk)}\n\n`);
          res.write("data: [DONE]\n\n");
          res.end();
          return;
        }

        sendJson(
          res,
          200,
          {
            id: completionId,
            object: "chat.completion",
            created,
            model: requestedModel,
            choices: [
              {
                index: 0,
                message: {
                  role: "assistant",
                  content: assistantContent
                },
                finish_reason: "stop"
              }
            ],
            usage: {
              prompt_tokens: promptTokens,
              completion_tokens: completionTokens,
              total_tokens: promptTokens + completionTokens
            },
            flashpoint: flashpointSummary
          },
          flashpointHeaders
        );
        return;
      }

      // 9b. Anthropic Messages API Verification Gateway (/v1/messages)
      if (method === "POST" && pathname === "/v1/messages") {
        const body = await readJsonBody(req);
        const {
          requestedModel,
          flashpointHeaders,
          flashpointSummary,
          assistantContent,
          promptTokens,
          completionTokens
        } = await executeGatewayRace(req, body, "flashpoint/cegis-ultrafast");

        const messageId = `msg_flashpoint_${Date.now().toString(36)}`;

        if (body.stream === true) {
          setCorsHeaders(res);
          for (const [k, v] of Object.entries(flashpointHeaders)) {
            res.setHeader(k, v);
          }
          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive"
          });

          writeSseEvent(res, "message_start", {
            type: "message_start",
            message: {
              id: messageId,
              type: "message",
              role: "assistant",
              content: [],
              model: requestedModel,
              stop_reason: null,
              stop_sequence: null,
              usage: {
                input_tokens: promptTokens,
                output_tokens: 0
              }
            }
          });

          writeSseEvent(res, "content_block_start", {
            type: "content_block_start",
            index: 0,
            content_block: {
              type: "text",
              text: ""
            }
          });

          const chunkSize = 180;
          for (let i = 0; i < assistantContent.length; i += chunkSize) {
            const deltaText = assistantContent.slice(i, i + chunkSize);
            writeSseEvent(res, "content_block_delta", {
              type: "content_block_delta",
              index: 0,
              delta: {
                type: "text_delta",
                text: deltaText
              }
            });
          }

          writeSseEvent(res, "content_block_stop", {
            type: "content_block_stop",
            index: 0
          });

          writeSseEvent(res, "message_delta", {
            type: "message_delta",
            delta: {
              stop_reason: "end_turn",
              stop_sequence: null
            },
            usage: {
              output_tokens: completionTokens
            }
          });

          writeSseEvent(res, "message_stop", {
            type: "message_stop"
          });
          res.end();
          return;
        }

        sendJson(
          res,
          200,
          {
            id: messageId,
            type: "message",
            role: "assistant",
            model: requestedModel,
            content: [{ type: "text", text: assistantContent }],
            stop_reason: "end_turn",
            stop_sequence: null,
            usage: {
              input_tokens: promptTokens,
              output_tokens: completionTokens
            },
            flashpoint: flashpointSummary
          },
          flashpointHeaders
        );
        return;
      }

      // 10. Static workbench assets
      if (method === "GET" || method === "HEAD") {
        await serveStaticAsset(pathname, publicDir, res);
        return;
      }

      sendJson(res, 404, { error: `Route not found: ${method} ${pathname}` });
    } catch (err) {
      const status = err?.statusCode || 500;
      if (!res.headersSent) {
        sendJson(res, status, { error: err?.message || "Internal server error" });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4310);
  const server = createAppServer({ port });
  server.listen(port, "0.0.0.0", () => {
    console.log(`Flashpoint server listening on http://localhost:${port}`);
  });
}

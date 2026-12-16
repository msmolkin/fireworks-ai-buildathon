# Flashpoint Architecture & Protocol Specification (`SPEC.md`)

> **Sub-2-Second 2-Round CEGIS Incident Patch Racer, Sandbox Verifier & Drop-In Fireworks Nexus Verification Gateway**

---

## 1. Executive Thesis & Why 1,200+ tok/s Changes Everything

Most coding agents run a single-shot prompt against a `~45 tok/s` frontier model, emit one unverified diff, and force the developer to wait `30–60 seconds` before discovering a subtle regression in concurrency, boundary handling, or error rollback.

**Flashpoint** proves that **Fireworks Ultra-fast (`1,200+ tok/s`)** combined with **Fireworks Nexus** unlocks a qualitative systems phase transition: **2-Round Counterexample-Guided Inductive Synthesis (CEGIS)** inside the sub-2-second human flow budget.

### Mathematical Latency Proof

Suppose a complete 2-round CEGIS verification cycle requires:
- **Round 1 Parallel Speculative Fan-Out** (3 concurrent streams, max stream length `~650` tokens):
  1. `surgical` (`deepseek-v4p1-flash-1017-ultrafast`): Minimal targeted patch (`~480` tokens)
  2. `hardened` (`kimi-k3p1-pro-ultrafast`): Root-cause & rollback hardening (`~620` tokens)
  3. `adversarial` (`glm-fast-latest`): Adversarial Breaker synthesizing concurrency/rollback/boundary counterexample tests (`~540` tokens)
- **Isolated TAP Sandbox Verification Round 1**: `~120 ms` wall clock (parallel child `node --test --test-reporter=tap` processes)
- **Round 2 Conditional Counterexample Micro-Repair** (`~380` tokens fed with the exact failing TAP counterexample diagnostic):
  - Triggered whenever `surgical` passes `baselineTests` (`100%`) but is caught by the Breaker's `adversarialTests`!
- **Isolated TAP Sandbox Re-Verification Round 2**: `~95 ms`

Total causal token depth across 2 sequential causal rounds = `~650 + ~380 = ~1,030` critical-path tokens (and `~2,020` total generated tokens across all lanes):

| Metric | Legacy `45 tok/s` Frontier | Flashpoint on Fireworks Ultra-fast (`1,200+ tok/s`) | Advantage |
|---|---:|---:|---|
| Round 1 TTFT + Stream | `~15,100 ms` (causal) / `~37,000 ms` (serialized 3-way) | `~55 ms` TTFT + `~520 ms` stream | **~28x–65x faster** |
| Sandbox Verification R1 | `~120 ms` | `~120 ms` | Real `node:test` TAP |
| Round 2 CEGIS Micro-Repair | `~8,900 ms` | `~320 ms` | **~28x faster** |
| Sandbox Verification R2 | `~95 ms` | `~95 ms` | Real `node:test` TAP |
| **Serialized 3-Way Fan-Out (Theoretical)** | **`~46,100 ms – ~54,000 ms`** | **`634 ms – 1,114 ms`** | **`< 1.2s` interactive** |
| **Measured Causal Baseline (`estimateFrontierBaseline`)** | **`10,064 ms – 19,218 ms`** (`71,249 ms` 5-suite) | **`634 ms – 1,114 ms`** (`4,606 ms` 5-suite) | **`15.4x` avg speedup** |
| **Measured Cost (5-Scenario Sweep)** | **`$0.144015`** (`~$0.024–$0.034`/incident) | **`$0.011136`** (`~$0.0018–$0.0025`/incident) | **`92.3%` avg cost saved** |

*(See [docs/BENCHMARKS.md](docs/BENCHMARKS.md) for the full measured 5-scenario sweep: `1,243 tok/s` avg peak / `1,258 tok/s` max, `3` Round-2 repairs triggered, `5/5` verified winners.)*

---

## 2. System Architecture & 2-Round CEGIS State Machine

```mermaid
flowchart LR
    Req["Incident / OpenAI & Anthropic /v1 / MCP"] --> Router["Nexus AST Difficulty Router\n(open-weight vs nexus-auto)"]
    Router --> Base["Isolated TAP Sandbox\nReproduce Baseline Failure"]
    Base --> R1A["Lane A: Surgical Fix\ndeepseek-v4p1-flash-1017-ultrafast"]
    Base --> R1B["Lane B: Root-Cause Hardened\nkimi-k3p1-pro-ultrafast / auto"]
    Base --> R1C["Lane C: Adversarial Breaker\nglm-fast-latest"]
    R1A --> Sbx1["Parallel TAP Sandbox\nBaseline + Adversarial Tests"]
    R1B --> Sbx1
    R1C --> Sbx1
    Sbx1 -->|"Surgical passes baseline,\nfails adversarial"| R2["Round 2 CEGIS Micro-Repair\nExact TAP Counterexample -> Ultra-fast"]
    R2 --> Sbx2["TAP Sandbox Re-Verify"]
    Sbx1 -->|"All tests green"| Select["Pareto Winner Selector\n(100% Pass -> Min Diff -> Min Latency)"]
    Sbx2 --> Select
    Select --> Out["Verified Diff + SHA-256 Attestation\n+ /v1 Headers + Nexus CLI / MCP"]
```

```mermaid
sequenceDiagram
    participant U as Workbench / CLI / /v1 Client
    participant R as Nexus AST Router
    participant FW as Fireworks Inference API (1,200+ tok/s)
    participant SBX as Isolated Node TAP Sandbox

    U->>R: Submit buggyCode + baselineTests + mode
    R-->>U: SSE route (complexity score, lane assignments)
    R->>SBX: Execute baselineTests on buggyCode
    SBX-->>U: SSE baseline (reproduced failure + TAP cases)
    par Round 1 Speculative Fan-out
        R->>FW: Stream Lane A (Surgical)
        R->>FW: Stream Lane B (Hardened / Auto)
        R->>FW: Stream Lane C (Adversarial Breaker)
    end
    FW-->>U: SSE token frames (1,200+ tok/s vs 45 tok/s clock)
    R->>SBX: Execute Baseline + Adversarial TAP suites per candidate
    SBX-->>U: SSE lane_verified (Lane A caught on adversarial edge case!)
    R->>FW: Round 2 CEGIS Micro-Repair with failing TAP diagnostic
    FW-->>U: SSE token frames (Round 2)
    R->>SBX: Re-verify Lane A repairedCode
    SBX-->>U: SSE cegis_repair (before 3/5 -> after 5/5 green)
    R-->>U: SSE complete (winner diff, speedup, cost savings, Nexus config)
```

---

## 3. Fireworks Nexus Dual-Track Protocol

Flashpoint supports **both** Fireworks Ultrafast Buildathon model tracks via an explicit routing switch:

1. **`open-weight` Mode (Open-Weight Only Track)**:
   - Strictly restricts all inference to Fireworks open-weight Ultra-fast / fast routers:
     - `accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast`
     - `accounts/fireworks/routers/kimi-k3p1-pro-ultrafast`
     - `accounts/fireworks/routers/glm-fast-latest`
2. **`nexus-auto` Mode (Open + Closed Weights / Nexus Auto Track)**:
   - Computes an AST/lexical complexity score (`0..100`) from code length, async/concurrency primitives (`Promise`, `async`, `await`, `Map`, `setTimeout`), SQL/security patterns, and cyclomatic branching.
   - Routes fast lanes (`surgical`, `adversarial`, `cegis_repair`) to open-weight Ultra-fast routers while routing high-complexity architectural hardening (`hardened`) through Fireworks **Nexus Auto** (`model: "auto"`).
   - Forwards `Authorization: Bearer <FIREWORKS_API_KEY>` and `X-Fireworks-Api-Key: <FIREWORKS_API_KEY>` to `https://api.fireworks.ai/inference/v1/chat/completions`, and optionally forwards `x-anthropic-api-key` / `x-openai-api-key` **only** on `model === "auto"` turns.

### December 2026 Serving Tiers, Serverless LoRA & Cyber Access Pluggability
- **Expanded Spot Tier (`50% off` Background CI)**:
  - `servingTier: "spot"` (via UI segmented toggle, `--tier spot`, or `flashpoint/cegis-spot`) switches default lanes to Fireworks Spot routers: `deepseek-v4p1-flash-1017-us-spot`, `kimi-k3p1-pro-us-spot` (unless escalated to `auto`), and `glm-5p3-us-spot` (`540–620 tok/s`).
  - **Live Preemption Fallback (`SPOT_PREEMPTION_FALLBACK_MAP`)**: When a live Spot completion returns HTTP `429` or `503` (capacity/preemption), `src/nexus/client.mjs` retries once automatically on the paired Ultra-fast router (`deepseek-v4p1-flash-1017-ultrafast`, `kimi-k3p1-pro-ultrafast`, `glm-fast-latest`) and surfaces `preemptionFallback: true`.
- **No-GPU Serverless LoRA (`accounts/{acct}/models/{adapter}`)**:
  - Validated by `isValidFireworksLoraId` (`/api/race`, `/api/nexus/route`, `/api/benchmark`, `/v1/*`, `--lora`, `FIREWORKS_LORA_ADAPTER`, and `#input-lora-model`), overriding Lane A (`surgical`) at base per-token pricing (`$0` idle GPU).
- **Forge-cyber-1 (Cyber Access Program) Honest Pluggability**:
  - `routeIncident` detects CWE/security signals (`sql-query-construction` and unsafe `eval`, `innerHTML`, `dangerouslySetInnerHTML`, `execSync`, or SQL patterns) and emits `nexusDecision.securitySignalDetected` and `nexusDecision.securityAdvisory`.
  - Lane A runs on the `DeepSeek-V4.1-Flash` open base shared by `Forge-cyber-1` with pluggable Serverless LoRA / Cyber Access adapter routing; `Forge-cyber-1` explicitly requires Fireworks Cyber Access Program sandbox approval.

### Execution Modes (Transparency Guarantee)
- **Live Fireworks API Mode**: Active whenever `FIREWORKS_API_KEY` is configured in the server environment or passed securely per request from session memory. Performs live `GET /models` key verification (`/api/nexus/ping`) and live SSE streaming against `https://api.fireworks.ai/inference/v1/chat/completions`.
- **Recorded Benchmark Replay Mode**: Active when no API key is configured or when explicitly toggled. Streams authentic recorded candidate tokens paced at Fireworks Ultra-fast velocity (`~1,180–1,280 tok/s`) against a live `45 tok/s` comparator clock, **while still executing 100% real Node.js child-process `node:test` TAP verification and live fault mutations**. The UI and CLI label this mode explicitly as `Recorded benchmark replay`.

---

## 4. Dual-Protocol Verification Gateway (`/v1/chat/completions` & `/v1/messages`)

Any external coding agent, SDK, or script can point either its OpenAI `baseURL` (`http://localhost:4310/v1`) or Anthropic `ANTHROPIC_BASE_URL` (`http://localhost:4310`) to Flashpoint:

- **`GET /v1/models`**: Returns OpenAI-formatted model list containing:
  - `flashpoint/cegis-ultrafast` (Open-weight 2-round CEGIS verifier)
  - `flashpoint/cegis-spot` (Open-weight 50%-off Spot CI 2-round CEGIS verifier)
  - `flashpoint/nexus-auto` (Nexus Auto + 2-round CEGIS verifier)
  - Underlying Fireworks catalog models (including `*-us-spot` routers)
- **`POST /v1/chat/completions`** (OpenAI Chat Completions Verification Gateway):
  - Accepts standard OpenAI chat completion payloads (`model`, `messages`, `stream`, optional `flashpoint` metadata with `scenarioId`, `buggyCode`, `baselineTests`).
  - Extracts fenced JS/test blocks from `messages` (or matches a scenario / runs the `webhook-idempotency` showcase incident when invoked with a general demo prompt).
  - Runs the full 2-round CEGIS verification loop and returns a standard OpenAI completion JSON object (or SSE `chat.completion.chunk` stream when `stream: true`) plus `flashpoint.attestation`.
- **`POST /v1/messages`** (Anthropic Messages Verification Gateway):
  - Accepts standard Anthropic Messages payloads (`model`, `max_tokens`, `system`, `messages` with string or `[{ type: "text", text }]` blocks, `stream`, optional `flashpoint` metadata) and reads `x-api-key`, `x-fireworks-api-key`, or `Authorization: Bearer` headers.
  - Runs the same 2-round CEGIS verification loop and returns an Anthropic `message` JSON payload (or standard Anthropic SSE frames: `message_start`, `content_block_start`, `content_block_delta`, `content_block_stop`, `message_delta`, `message_stop` when `stream: true`) plus `flashpoint.attestation`.
- **Verification Proof Response Headers** (exposed via CORS on both `/v1/chat/completions` and `/v1/messages`):
  - `x-flashpoint-winner-model`
  - `x-flashpoint-cegis-rounds`
  - `x-flashpoint-tests-passed`
  - `x-flashpoint-tok-per-sec`
  - `x-flashpoint-cost-saved-pct`
  - `x-flashpoint-execution-mode`
  - `x-flashpoint-serving-tier`
  - `x-flashpoint-lora-adapter` (present when Serverless LoRA is active)
  - `x-flashpoint-attestation-sha256`

---

## 5. Native MCP Server, CI Attestations, Offline Synthesizer & Fleet Benchmark

- **Native MCP Server (`./bin/flashpoint.mjs mcp`, `src/mcp/server.mjs`)**:
  - Speaks JSON-RPC 2.0 Model Context Protocol (`protocolVersion: "2024-11-05"`) over clean `stdio` (supporting both newline-delimited JSON-RPC and `Content-Length:` framing).
  - Exposes 4 tools:
    1. `flashpoint_cegis_fix`: Run 2-round CEGIS verification on a `scenarioId` or custom `{ buggyCode, baselineTests }` (with optional `servingTier: "ultrafast" | "spot"` and `loraModel: "accounts/<org>/models/<adapter>"`) and return the winning diff, patched source, `cegisRepair` (if triggered), `servingTier`, `loraAdapter`, and SHA-256 `attestation`.
    2. `flashpoint_verify_sandbox`: Execute `{ code, testCode, timeoutMs }` inside the isolated Node TAP sandbox.
    3. `flashpoint_mutate_fault`: Inject a deterministic test-breaking semantic fault (`src/sandbox/mutator.mjs`) for validation or live demos.
    4. `flashpoint_nexus_route`: Run `routeIncident` AST complexity scoring and Fireworks Nexus model assignment (with optional `servingTier` and `loraModel`).
  - Install Nexus CLI via `curl -fsSL https://nexus.fireworks.ai/install.sh | bash` and register the MCP server via `claude mcp add flashpoint -- node ./bin/flashpoint.mjs mcp` (or `.mcp.json` via `./bin/flashpoint.mjs nexus-config --harness mcp`, with optional `--tier` and `--lora` flags for exported `/v1` cURL snippets).
- **SHA-256 Verification Attestation Receipts (`src/nexus/attestation.mjs`, `flashpoint ci --attest`)**:
  - Computes canonical SHA-256 digests (`buggyCodeSha256`, `baselineTestsSha256`, `verifiedPatchSha256`, `bundleSha256`), `servingTier` (`"ultrafast" | "spot"`), `loraAdapter`, and `attestationId` (`fp_att_<16 hex>`). When `servingTier !== "ultrafast"` or `loraAdapter !== null`, `servingTier` and `loraAdapter` are hashed directly into `bundleSha256` for distinct Spot/LoRA digests while preserving backward-compatible default Ultra-fast digests.
  - Emitted in `complete` SSE events, `/v1` `flashpoint.attestation` + `x-flashpoint-attestation-sha256` header, MCP `flashpoint_cegis_fix`, downloadable in the Workbench (`flashpoint-attestation-<scenarioId>.json`), and writable in CI via `./bin/flashpoint.mjs ci [scenarioId | <targetFile> <testFile>] --attest receipt.json` (exiting `0` only if `winner.passedAll === true`).
- **Offline Custom AST Fault-Repair Synthesizer (`src/sandbox/synthesizer.mjs`)**:
  - When custom `buggyCode` + `baselineTests` (or modified built-in scenarios) are submitted via `flashpoint fix`, `flashpoint ci`, Workbench `Custom module & test`, `/v1/*`, or MCP `flashpoint_cegis_fix` without `FIREWORKS_API_KEY`, `generateHeuristicRepairs` and `synthesizeOfflineCandidates` evaluate up to 24 priority-ordered single-line AST/operator repairs (boundary operators, equality inversions, guard bypasses, `finally` lock restores, off-by-ones, `Math.max(0, dt)` timestamp clamps) in parallel sandbox batches of 4 to synthesize verified `surgical`, `hardened`, and `adversarial` candidates locally.
- **Live 5-Incident Fleet Sweep (`POST /api/benchmark`) & Team ROI Simulator**:
  - Streams `suite_start`, `scenario_start`, `scenario_complete`, and `suite_complete` SSE frames across all 5 built-in scenarios (`webhook-idempotency`, `rate-limiter-drift`, `sse-chunk-parser`, `sql-null-filter`, `dag-scheduler-lock`), powering the Workbench's **5-incident suite & ROI** tab (`25–2,500` verified repairs/day simulator).

---

## 6. SSE Event Contract (`POST /api/race`)

`POST /api/race` responds with `Content-Type: text/event-stream; charset=utf-8`, emitting JSON frames:

1. `event: route` — `{ routingMode, executionMode, complexity, lanes: [{ strategy, label, modelId, apiModel, openWeight }] }`
2. `event: baseline` — `{ passed, passedCount, failedCount, totalCount, durationMs, cases }`
3. `event: token` — `{ round: 1|2, strategy, modelId, chunk, tokensGenerated, ttftMs, elapsedMs, tokPerSec, legacyTokensAt45Tps }`
4. `event: lane_verified` — `{ round: 1, strategy, modelId, label, rationale, patchedCode, adversarialTests, passedBaseline, passedAdversarial, passedAll, totalTestsPassed, totalTestsRun, baselineResult, adversarialResult, diff, generationMs, sandboxMs, tokPerSec, ttftMs, tokensGenerated, costUsd, fallbackReason }`
5. `event: cegis_repair` — `{ lane, round: 2, modelId, counterexampleCaught, beforeScore, afterScore, repairedCode, adversarialTests, unifiedDiff, diff, passedBaseline, passedAdversarial, passedAll, totalTestsPassed, totalTestsRun, baselineResult, adversarialResult, repairMs, sandboxMs, tokPerSec, ttftMs, tokensGenerated, costUsd }`
6. `event: complete` — `{ winner, lanes, cegisRepair, cegisRoundsUsed, counterexamplesCaught, attestation, summaryMetrics: { wallMs, legacyWallMs, speedupFactor, totalTokens, totalCostUsd, frontierCostUsd, costSavedPct, peakTokPerSec }, nexusConfig }`

---

## 7. Isolated Sandbox & Live Fault Mutator Security Spec

- **Ephemeral Workspace**: Each execution creates a fresh temp folder via `fs.mkdtemp(path.join(os.tmpdir(), "flashpoint-sbx-"))`, writes `package.json` (`{"type":"module"}`), `target.mjs`, and `suite.test.mjs`, and deletes the directory in `finally`.
- **Stripped Environment**: Spawns `process.execPath` (`--test --test-reporter=tap suite.test.mjs`) with ONLY `{ PATH: process.env.PATH, NODE_NO_WARNINGS: "1" }`. Never exposes `FIREWORKS_API_KEY` or process secrets to evaluated code.
- **Hard Wall-Clock Timeout**: `2,500 ms` child-process timeout prevents infinite loops or deadlocks from stalling the server.
- **Live Fault Mutator (`POST /api/sandbox/mutate`)**: Injects one deterministic single-line semantic fault (`===` -> `!==`, `>=` -> `>`, `<=` -> `<`, lock cleanup removal, `Math.max` -> `Math.min`, or `Math.min` -> `Math.max`) and returns the unified diff + live failing TAP report.

---

## 8. Workbench Design System (`gemini-frontend-design`)

- **Direct-to-Workbench Opening (`y = 0`)**: Zero marketing hero banner. Opens immediately into a single-screen interactive workbench with a compact `56px` single-line header.
- **Palette**: Warm architectural stone canvas (`#F6F5F1`), crisp workbench panes (`#FFFFFF`), subtle well (`#ECEAE3`), carbon code/diff surfaces (`#141619`), deep ink text (`#111315`), muted slate (`#50565E`), `1px` hairlines (`#DFDDD4`), Ignition Vermilion graphical bars (`#E5481A`) paired with WCAG AA accessible `--accent-ink` (`#C2360D`, `5.48:1` on `#FFFFFF` and `4.56:1` on `#ECEAE3`) for primary CTA and text accents, and semantic pass/fail (`#147A46` / `#C42525`).
- **Typography**: `Space Grotesk` + `JetBrains Mono` (`tabular-nums` on all speed, token, and cost telemetry). Strictly 3 body sizes (`1.1875rem`, `0.9375rem`, `0.8125rem` / `13px`), zero text `< 13px` above the fold, zero decorative chips/eyebrows/nested cards/em-dashes/`transition: all`, full `@media (prefers-reduced-motion: reduce)` support, and zero horizontal overflow on `390x844` mobile.
- **Wave 2 Interactive Surfaces**: Pre-populated `Custom module & test` starter (`calculateTierDiscount`), `Download receipt` button (`flashpoint-attestation-<scenarioId>.json`), Dual-Protocol `/v1` Gateway toggle (`OpenAI /v1/chat/completions` vs `Anthropic /v1/messages`), `MCP server` harness radio in Fireworks Nexus CLI, and **5-incident suite & ROI** tab (`POST /api/benchmark` + interactive Team ROI Simulator).
- **Wave 4 December 2026 Surfaces**: Compact `Ultra-fast` vs `Spot CI (50% off)` segmented toggle in `#nexus-route-strip`, `securityAdvisory` banner for CWE / Cyber Access signals, `#input-lora-model` Serverless LoRA input in `#key-drawer`, and Spot CI cost modeling in the Team ROI Simulator.

---

## 9. Public Repositories

- Primary Git Mirror: `https://www.smolkin.org/git/gemini-scratch.git`
- Project Showcase Mirror: `https://www.smolkin.org/git/flashpoint.git`

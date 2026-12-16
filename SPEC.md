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

| Metric | Legacy `45 tok/s` Frontier (Sequential/Single-Thread) | Flashpoint on Fireworks Ultra-fast (`1,200+ tok/s`) | Advantage |
|---|---:|---:|---|
| Round 1 TTFT + Stream | `~15,100 ms` (single) / `~37,000 ms` (3-way) | `~55 ms` TTFT + `~520 ms` stream | **~28x–65x faster** |
| Sandbox Verification R1 | `~120 ms` | `~120 ms` | Real `node:test` TAP |
| Round 2 CEGIS Micro-Repair | `~8,900 ms` | `~320 ms` | **~28x faster** |
| Sandbox Verification R2 | `~95 ms` | `~95 ms` | Real `node:test` TAP |
| **Total End-to-End 2-Round CEGIS** | **`~46,100 ms` – `~54,000 ms`** | **`~1,110 ms` – `~1,650 ms`** | **`< 2.0s` interactive** |
| **Cost per Verified Incident** | `~$0.025–$0.045` | `~$0.0008–$0.0016` | **~95% cost savings** |

---

## 2. System Architecture & 2-Round CEGIS State Machine

```mermaid
flowchart LR
    Req["Incident / OpenAI /v1 Request"] --> Router["Nexus AST Difficulty Router\n(open-weight vs nexus-auto)"]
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
    Select --> Out["Verified Diff + HTTP Headers\n+ Fireworks Nexus CLI Config"]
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

### Execution Modes (Transparency Guarantee)
- **Live Fireworks API Mode**: Active whenever `FIREWORKS_API_KEY` is configured in the server environment or passed securely per request from session memory. Performs live `GET /models` key verification (`/api/nexus/ping`) and live SSE streaming against `https://api.fireworks.ai/inference/v1/chat/completions`.
- **Recorded Benchmark Replay Mode**: Active when no API key is configured or when explicitly toggled. Streams authentic recorded candidate tokens paced at Fireworks Ultra-fast velocity (`~1,180–1,280 tok/s`) against a live `45 tok/s` comparator clock, **while still executing 100% real Node.js child-process `node:test` TAP verification and live fault mutations**. The UI and CLI label this mode explicitly as `Recorded benchmark replay`.

---

## 4. Drop-In OpenAI-Compatible Verification Gateway (`/v1`)

Any external coding agent, SDK, or script can point its OpenAI `baseURL` to Flashpoint (e.g., `http://localhost:4310/v1`):

- **`GET /v1/models`**: Returns OpenAI-formatted model list containing:
  - `flashpoint/cegis-ultrafast` (Open-weight 2-round CEGIS verifier)
  - `flashpoint/nexus-auto` (Nexus Auto + 2-round CEGIS verifier)
  - Underlying Fireworks catalog models
- **`POST /v1/chat/completions`**:
  - Accepts standard OpenAI chat completion payloads (`model`, `messages`, `stream`, optional `flashpoint` metadata with `scenarioId`, `buggyCode`, `baselineTests`).
  - Extracts fenced JS/test blocks from `messages` (or matches a scenario / runs the `webhook-idempotency` showcase incident when invoked with a general demo prompt).
  - Runs the full 2-round CEGIS verification loop and returns a standard OpenAI completion JSON object (or SSE `chat.completion.chunk` stream when `stream: true`) with:
    - `x-flashpoint-winner-model`
    - `x-flashpoint-cegis-rounds`
    - `x-flashpoint-tests-passed`
    - `x-flashpoint-tok-per-sec`
    - `x-flashpoint-cost-saved-pct`
    - `x-flashpoint-execution-mode`

---

## 5. SSE Event Contract (`POST /api/race`)

`POST /api/race` responds with `Content-Type: text/event-stream; charset=utf-8`, emitting JSON frames:

1. `event: route` — `{ routingMode, executionMode, complexity, lanes: [{ strategy, label, modelId, apiModel, openWeight }] }`
2. `event: baseline` — `{ passed, passedCount, failedCount, totalCount, durationMs, cases }`
3. `event: token` — `{ round: 1|2, strategy, modelId, chunk, tokensGenerated, ttftMs, elapsedMs, tokPerSec, legacyTokensAt45Tps }`
4. `event: lane_verified` — `{ round: 1, strategy, modelId, label, rationale, patchedCode, adversarialTests, passedBaseline, passedAdversarial, passedAll, totalTestsPassed, totalTestsRun, baselineResult, adversarialResult, diff, generationMs, sandboxMs, tokPerSec, ttftMs, tokensGenerated, costUsd, fallbackReason }`
5. `event: cegis_repair` — `{ lane, round: 2, modelId, counterexampleCaught, beforeScore, afterScore, repairedCode, adversarialTests, unifiedDiff, diff, passedBaseline, passedAdversarial, passedAll, totalTestsPassed, totalTestsRun, baselineResult, adversarialResult, repairMs, sandboxMs, tokPerSec, ttftMs, tokensGenerated, costUsd }`
6. `event: complete` — `{ winner, lanes, cegisRepair, cegisRoundsUsed, counterexamplesCaught, summaryMetrics: { wallMs, legacyWallMs, speedupFactor, totalTokens, totalCostUsd, frontierCostUsd, costSavedPct, peakTokPerSec }, nexusConfig }`

---

## 6. Isolated Sandbox & Live Fault Mutator Security Spec

- **Ephemeral Workspace**: Each execution creates a fresh temp folder via `fs.mkdtemp(path.join(os.tmpdir(), "flashpoint-sbx-"))`, writes `package.json` (`{"type":"module"}`), `target.mjs`, and `suite.test.mjs`, and deletes the directory in `finally`.
- **Stripped Environment**: Spawns `process.execPath` (`--test --test-reporter=tap suite.test.mjs`) with ONLY `{ PATH: process.env.PATH, NODE_NO_WARNINGS: "1" }`. Never exposes `FIREWORKS_API_KEY` or process secrets to evaluated code.
- **Hard Wall-Clock Timeout**: `2,500 ms` child-process timeout prevents infinite loops or deadlocks from stalling the server.
- **Live Fault Mutator (`POST /api/sandbox/mutate`)**: Injects one deterministic single-line semantic fault (`===` -> `!==`, `>=` -> `>`, `<=` -> `<`, lock cleanup removal, `Math.max` -> `Math.min`, or `Math.min` -> `Math.max`) and returns the unified diff + live failing TAP report.

---

## 7. Workbench Design System (`gemini-frontend-design`)

- **Direct-to-Workbench Opening (`y = 0`)**: Zero marketing hero banner. Opens immediately into a single-screen interactive workbench with a compact `56px` single-line header.
- **Palette**: Warm architectural stone canvas (`#F6F5F1`), crisp workbench panes (`#FFFFFF`), subtle well (`#ECEAE3`), carbon code/diff surfaces (`#141619`), deep ink text (`#111315`), muted slate (`#50565E`), `1px` hairlines (`#DFDDD4`), Ignition Vermilion primary CTA (`#E5481A`), and semantic pass/fail (`#147A46` / `#C42525`).
- **Typography**: `Space Grotesk` + `JetBrains Mono` (`tabular-nums` on all speed, token, and cost telemetry). Strictly 3 body sizes (`1.1875rem`, `0.9375rem`, `0.8125rem` / `13px`), zero text `< 13px` above the fold, zero decorative chips/eyebrows/nested cards/em-dashes/`transition: all`, full `@media (prefers-reduced-motion: reduce)` support, and zero horizontal overflow on `390x844` mobile.

---

## 8. Public Repositories

- Primary Git Mirror: `https://www.smolkin.org/git/gemini-scratch.git`
- Project Showcase Mirror: `https://www.smolkin.org/git/flashpoint.git`

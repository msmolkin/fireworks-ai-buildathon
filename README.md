# Flashpoint

> **Sub-2-Second 2-Round CEGIS Incident Patch Racer, Isolated Node TAP Sandbox Verifier & Drop-In Fireworks Nexus Verification Gateway**

At `~45 tok/s`, a multi-round coding agent that generates patches, writes adversarial counterexample tests, and repairs subtle concurrency or boundary regressions takes **46–54 seconds** per incident. At **1,200+ tok/s** on **Fireworks Ultra-fast** and **Fireworks Nexus**, the entire **2-round Counterexample-Guided Inductive Synthesis (CEGIS)** loop completes in **`< 2.0s`** (`~1.1s–1.65s`) at **~95% lower inference cost**.

Flashpoint turns raw token speed into **verified code correctness**—catching patches that pass baseline unit tests (`100%`) yet fail under adversarial concurrency, rollback, or clock-skew conditions, and repairing them in Round 2 before a single diff reaches your editor.

---

## Why 1,200+ tok/s Unlocks 2-Round CEGIS

A complete 2-round CEGIS verification cycle spans `~1,030` critical-path causal tokens (`~650` in Round 1 speculative fan-out + `~380` in Round 2 counterexample repair) plus two isolated `node:test` TAP sandbox runs (`~120 ms` + `~95 ms`):

| Stage | Legacy `45 tok/s` Closed Frontier | Flashpoint on Fireworks Ultra-fast (`1,200+ tok/s`) | Speedup |
|---|---:|---:|---|
| Round 1 TTFT + 3-Way Fan-Out (`~650` causal tok) | `~15,100 ms` (1-way) / `~37,000 ms` (3-way) | `~55 ms` TTFT + `~520 ms` stream | **28x–65x faster** |
| Isolated TAP Sandbox Round 1 (`node --test`) | `~120 ms` | `~120 ms` | Real child-process TAP |
| Round 2 CEGIS Micro-Repair (`~380` tok) | `~8,900 ms` | `~320 ms` | **~28x faster** |
| Isolated TAP Sandbox Round 2 (`node --test`) | `~95 ms` | `~95 ms` | Real child-process TAP |
| **Total 2-Round CEGIS Wall Time** | **`~46,100 ms – ~54,000 ms`** | **`~1,110 ms – ~1,650 ms`** | **`< 2.0s` interactive** |
| **Estimated Cost per Verified Incident** | `~$0.025 – $0.045` | `~$0.0008 – $0.0016` | **~95% cost savings** |

---

## Architecture (`2-Round CEGIS + Fireworks Nexus`)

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

### Dual-Track Model Coverage

1. **`open-weight` Track (Open-Weight Only)**:
   - `surgical`: `accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast` (`~1,240 tok/s`, `48 ms` TTFT)
   - `hardened`: `accounts/fireworks/routers/kimi-k3p1-pro-ultrafast` (`~1,180 tok/s`, `56 ms` TTFT)
   - `adversarial`: `accounts/fireworks/routers/glm-fast-latest` (`~960 tok/s`, `62 ms` TTFT)
   - `cegis_repair`: `accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast`
2. **`nexus-auto` Track (Open + Closed Weights / Fireworks Nexus Auto)**:
   - Computes an AST/lexical complexity score (`0..100`) across async concurrency, lock/cleanup patterns, and branching.
   - Routes `hardened` architectural verification through Fireworks Nexus (`model: "auto"`) while keeping fast `surgical`, `adversarial`, and `cegis_repair` lanes on open-weight Ultra-fast routers.

### December 2026 Fireworks AI Integrations (Spot CI, Serverless LoRA & Cyber Access)

1. **Expanded Spot Tier (`50% off` Background CI)**:
   - Toggle **Spot CI (50% off)** in the Workbench route strip, pass `--tier spot` to `flashpoint race` / `fix` / `ci`, or call the `/v1` gateway with `"model": "flashpoint/cegis-spot"`.
   - Routes across Fireworks December 2026 Spot routers: `accounts/fireworks/routers/deepseek-v4p1-flash-1017-us-spot`, `accounts/fireworks/routers/kimi-k3p1-pro-us-spot`, and `accounts/fireworks/routers/glm-5p3-us-spot`.
   - **Automatic Preemption Fallback**: If a live Spot request receives HTTP `429` or `503` preemption/capacity errors, Flashpoint automatically retries once on the paired Ultra-fast router (`SPOT_PREEMPTION_FALLBACK_MAP`) and flags `preemptionFallback: true`.
2. **No-GPU Serverless LoRA (`$0` Idle GPU)**:
   - Supply a fine-tuned adapter via `--lora accounts/{acct}/models/{adapter}`, `FIREWORKS_LORA_ADAPTER`, or `#input-lora-model` in the Workbench **Fireworks key** drawer.
   - Pins Lane A (`surgical`) to your Serverless LoRA adapter at base per-token pricing (`$0` idle GPU overhead).
3. **Forge-cyber-1 (Cyber Access Program) Honest Pluggability**:
   - Flashpoint detects CWE / SQL safety signals (e.g. `sql-null-filter` and unsafe `eval`, `innerHTML`, `dangerouslySetInnerHTML`, `execSync`, or raw SQL patterns) and displays an advisory in the Workbench route strip and CLI.
   - Because Lane A runs on the **DeepSeek-V4.1-Flash** open base shared by **Forge-cyber-1**, teams enrolled in Fireworks' Cyber Access Program can plug in a Cyber Access / Serverless LoRA adapter directly via `#input-lora-model` or `--lora` (explicitly noting that Forge-cyber-1 itself requires Fireworks Cyber Access Program sandbox approval).

---

## 10-Second Quickstart

Requires **Node.js `>= 22.0.0`** (tested on Node `v26.15.0`, zero external npm dependencies).

```bash
# 1. Start the Flashpoint Workbench & OpenAI /v1 Verification Gateway (http://localhost:4310)
npm start

# 2. Run the full test suite (sandbox TAP runner, Nexus router/racer/gateway, CLI)
npm test

# 3. Run the 5-scenario CEGIS benchmark suite (writes docs/BENCHMARKS.md with --write-doc)
npm run bench -- --write-doc

# 4. Run a live terminal CEGIS race on the Stripe webhook idempotency incident
./bin/flashpoint.mjs race webhook-idempotency --mode open-weight
```

### Optional: Enable Live Fireworks Ultra-fast & Nexus Auto Streaming

```bash
export FIREWORKS_API_KEY="fw_..."
npm start
```

Without `FIREWORKS_API_KEY`, Flashpoint runs in **Recorded benchmark replay** mode (explicitly labeled in the UI, CLI, and `x-flashpoint-execution-mode` header): tokens stream at authentic Fireworks Ultra-fast velocity (`~1,180–1,280 tok/s`) against a live `45 tok/s` comparator clock, while **100% of TAP unit/adversarial test execution and fault mutations run live** inside isolated `node --test` child-process sandboxes. For custom local modules or pasted `Custom module & test` code in replay mode, Flashpoint also runs its **Offline Custom AST Fault-Repair Synthesizer** (`src/sandbox/synthesizer.mjs`) to evaluate single-line semantic repairs directly against your `node:test` suite.

---

## Production Incident Scenarios & Benchmark Table

Run `npm run bench -- --write-doc` to generate a fresh, measured [docs/BENCHMARKS.md](docs/BENCHMARKS.md) on your machine. Target CEGIS profile across the 5 built-in production incidents:

| Scenario ID | Domain | Round-1 Trap Caught by Breaker | CEGIS R2 Repair | Target Wall Time | Legacy 45 tok/s |
|---|---|---|---|---:|---:|
| `webhook-idempotency` | Payments / Concurrency | `surgical` adds `inflight` map but leaks lock on gateway error | Adds `try/finally` eviction | `~1.3s` | `~48s` |
| `rate-limiter-drift` | API Gateway / Clocks | `surgical` caps capacity but fails negative NTP clock jump | Clamps `Math.max(0, dt)` | `~1.2s` | `~46s` |
| `sse-chunk-parser` | Streaming / TCP Framing | Split `\r\n\r\n` & partial UTF-8 JSON frames | Stateful line buffer | `~1.1s` | `~41s` |
| `sql-null-filter` | Query Compiler / Safety | Empty `IN ()`, `= $N` on `null`, unescaped identifiers | `IS NULL` + `FALSE` + quoting | `~1.2s` | `~43s` |
| `dag-scheduler-lock` | Async Orchestration | Diamond DAG hangs forever on shared parent rejection | Fast error propagation | `~1.2s` | `~44s` |

---

## Terminal CLI (`flashpoint`) & CI SHA-256 Attestations

```bash
./bin/flashpoint.mjs list
./bin/flashpoint.mjs race rate-limiter-drift --mode nexus-auto
./bin/flashpoint.mjs mutate ./target.mjs --write
./bin/flashpoint.mjs fix ./target.mjs ./target.test.mjs --mode open-weight --write
./bin/flashpoint.mjs ci webhook-idempotency --attest receipt.json
./bin/flashpoint.mjs ci webhook-idempotency --tier spot --attest receipt.json
./bin/flashpoint.mjs ci sql-null-filter --lora accounts/my-org/models/cwe-repair-lora --attest receipt.json
./bin/flashpoint.mjs ci ./target.mjs ./target.test.mjs --attest receipt.json --json
./bin/flashpoint.mjs mcp
./bin/flashpoint.mjs nexus-config --harness all --mode nexus-auto
```

- **`flashpoint ci --attest receipt.json`**: Runs the 2-round CEGIS verification gate on any scenario or local `<targetFile> <testFile>`, writes a canonical SHA-256 verification attestation JSON receipt (`buggyCodeSha256`, `baselineTestsSha256`, `verifiedPatchSha256`, `bundleSha256`), and exits `0` only if `winner.passedAll === true`.
- **Live 5-Incident Fleet Sweep & Team ROI Simulator**: In the Workbench UI (**5-incident suite & ROI** tab), click **Run 5-incident suite** to stream `POST /api/benchmark` across all 5 scenarios row-by-row and model monthly/annual spend and engineering hours saved (`25–2,500` verified repairs/day).

---

## Native MCP Server (`flashpoint mcp`)

Flashpoint includes a zero-dependency **Model Context Protocol (MCP)** JSON-RPC 2.0 server (`src/mcp/server.mjs`) over clean `stdio` (auto-supporting newline-delimited JSON-RPC and `Content-Length` framing) exposing 4 tools:

1. `flashpoint_cegis_fix` — Run 2-round CEGIS verification and return the winning diff, patched source, and attestation.
2. `flashpoint_verify_sandbox` — Execute `{ code, testCode, timeoutMs }` inside the isolated Node TAP sandbox.
3. `flashpoint_mutate_fault` — Inject a deterministic test-breaking semantic fault for verification testing.
4. `flashpoint_nexus_route` — Score AST complexity and return Fireworks Nexus lane routing and cost comparison.

Register Flashpoint directly in Claude Code or `.mcp.json`:

```bash
claude mcp add flashpoint -- node ./bin/flashpoint.mjs mcp
```

---

## Dual-Protocol `/v1` Verification Gateway (`/v1/chat/completions` & `/v1/messages`)

Point any OpenAI-compatible agent (`http://localhost:4310/v1`) or Anthropic-compatible agent (`http://localhost:4310`) to Flashpoint using virtual models `flashpoint/cegis-ultrafast` (`open-weight`), `flashpoint/cegis-spot` (`50%-off` Spot CI), or `flashpoint/nexus-auto` (`nexus-auto`):

```bash
# OpenAI Chat Completions Gateway
curl -s http://localhost:4310/v1/chat/completions \
  -H "Content-Type: application/json" \
  -D - \
  -d '{
    "model": "flashpoint/cegis-ultrafast",
    "messages": [
      {
        "role": "user",
        "content": "Fix the concurrency bug in webhook-idempotency and verify with adversarial tests."
      }
    ],
    "flashpoint": {
      "scenarioId": "webhook-idempotency"
    }
  }'

# Anthropic Messages Gateway (JSON or stream: true SSE)
curl -s http://localhost:4310/v1/messages \
  -H "Content-Type: application/json" \
  -H "anthropic-version: 2023-06-01" \
  -H "x-api-key: ${FIREWORKS_API_KEY:-demo-replay}" \
  -D - \
  -d '{
    "model": "flashpoint/cegis-ultrafast",
    "max_tokens": 1024,
    "messages": [
      {
        "role": "user",
        "content": "Fix the concurrency bug in webhook-idempotency and verify with adversarial tests."
      }
    ],
    "flashpoint": {
      "scenarioId": "webhook-idempotency"
    }
  }'
```

Every `/v1/chat/completions` and `/v1/messages` response includes verification telemetry headers:
- `x-flashpoint-winner-model`
- `x-flashpoint-cegis-rounds`
- `x-flashpoint-tests-passed`
- `x-flashpoint-tok-per-sec`
- `x-flashpoint-cost-saved-pct`
- `x-flashpoint-execution-mode`
- `x-flashpoint-serving-tier`
- `x-flashpoint-lora-adapter` (when a Serverless LoRA adapter is active)
- `x-flashpoint-attestation-sha256`

---

## Fireworks Nexus CLI Integration

Generate ready-to-paste harness and MCP configs anytime with `./bin/flashpoint.mjs nexus-config --harness all`:

```bash
curl -fsSL https://nexus.fireworks.ai/install.sh | bash
nexus login

# Launch coding harnesses through Fireworks Nexus
nexus claude
nexus codex
nexus opencode
nexus auto

# Or register the native Flashpoint MCP server
claude mcp add flashpoint -- node ./bin/flashpoint.mjs mcp
```

---

## Public Repositories

- Primary Mirror: `https://www.smolkin.org/git/gemini-scratch.git`
- Project Showcase Mirror: `https://www.smolkin.org/git/flashpoint.git`

## Documentation

- [Architecture & Latency Math](docs/ARCHITECTURE.md)
- [Buildathon Submission](docs/SUBMISSION.md)
- [2-Minute Demo Script](docs/DEMO_SCRIPT.md)
- [Technical Spec](SPEC.md)

# Flashpoint

> **Sub-2-Second 2-Round CEGIS Incident Patch Racer, Isolated Node TAP Sandbox Verifier & Drop-In Fireworks Nexus Verification Gateway**

At `~45 tok/s`, a serialized 3-way multi-round coding agent that generates patches, writes adversarial counterexample tests, and repairs subtle concurrency or boundary regressions takes **46–54 seconds** per incident (`10.1–19.2s` even along the single causal critical path in `estimateFrontierBaseline`). At **1,200+ tok/s** (`1,243 tok/s` avg peak / `1,258 tok/s` max) on **Fireworks Ultra-fast** and **Fireworks Nexus**, the entire **2-round Counterexample-Guided Inductive Synthesis (CEGIS)** loop completes in **`< 1.2s`** (`634–1,114 ms` measured per scenario, **`15.4x` average speedup**) at **`92.3%` lower inference cost** (`$0.011136` vs `$0.144015` across the 5-scenario sweep).

Flashpoint turns raw token speed into **verified code correctness**—catching patches that pass baseline unit tests (`100%`) yet fail under adversarial concurrency, rollback, or clock-skew conditions, and repairing them in Round 2 before a single diff reaches your editor.

---

## Why 1,200+ tok/s Unlocks 2-Round CEGIS

A complete 2-round CEGIS verification cycle spans `~1,030` critical-path causal tokens (`~650` in Round 1 speculative fan-out + `~380` in Round 2 counterexample repair; `~2,020` total tokens across all lanes) plus two isolated `node:test` TAP sandbox runs (`~120 ms` + `~95 ms`). Across the measured 5-scenario sweep in [docs/BENCHMARKS.md](docs/BENCHMARKS.md):

| Stage / Metric | Legacy `45 tok/s` Closed Frontier | Flashpoint on Fireworks Ultra-fast (`1,200+ tok/s`) | Speedup / Savings |
|---|---:|---:|---|
| Round 1 TTFT + 3-Way Fan-Out (`~650` causal tok) | `~15,100 ms` (causal 1-way) / `~37,000 ms` (serialized 3-way) | `~55 ms` TTFT + `~520 ms` stream | **28x–65x faster** |
| Isolated TAP Sandbox Round 1 (`node --test`) | `~120 ms` | `~120 ms` | Real child-process TAP |
| Round 2 CEGIS Micro-Repair (`~380` tok) | `~8,900 ms` | `~320 ms` | **~28x faster** |
| Isolated TAP Sandbox Round 2 (`node --test`) | `~95 ms` | `~95 ms` | Real child-process TAP |
| **Serialized 3-Way Fan-Out at 45 tok/s** | **`~46,100 ms – ~54,000 ms`** | **`634 ms – 1,114 ms`** | **`< 1.2s` interactive** |
| **Measured Causal Baseline (`estimateFrontierBaseline`)** | **`10,064 ms – 19,218 ms`** (`71,249 ms` total) | **`634 ms – 1,114 ms`** (`4,606 ms` total) | **`15.4x` avg speedup** |
| **Measured Cost (5-Scenario Sweep)** | **`$0.144015`** (`~$0.024–$0.034`/incident) | **`$0.011136`** (`~$0.0018–$0.0025`/incident) | **`92.3%` avg cost saved** |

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
   - **Automatic Preemption & Restricted-Model Recovery**: If a live Spot request receives HTTP `429` or `503` preemption/capacity errors, Flashpoint automatically retries once on the paired Ultra-fast router (`SPOT_PREEMPTION_FALLBACK_MAP`). If an explicit preview router or un-warmed LoRA adapter returns HTTP `403` or `404` on a restricted key, Flashpoint automatically retries once via Fireworks Nexus `model: "auto"` (`autoRouterFallback: true`) before ever dropping to replay.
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

Without `FIREWORKS_API_KEY`, Flashpoint runs in **Recorded benchmark replay** mode (explicitly labeled in the UI, CLI, and `x-flashpoint-execution-mode` header): tokens stream at authentic Fireworks Ultra-fast velocity (`~1,180–1,280 tok/s`) against a live `45 tok/s` comparator clock, while **100% of TAP unit/adversarial test execution and fault mutations run live** inside isolated `node --test` child-process sandboxes. For custom local modules (`flashpoint fix`, `flashpoint ci`), MCP `flashpoint_cegis_fix`, or pasted `Custom module & test` / modified scenario code in replay mode, Flashpoint also runs its **Offline Custom AST Fault-Repair Synthesizer** (`src/sandbox/synthesizer.mjs`) to evaluate up to 24 priority-ordered single-line semantic repairs in parallel batches of 4 directly against your `node:test` suite.

---

## Production Incident Scenarios & Benchmark Table

Run `npm run bench -- --write-doc` to generate a fresh, measured [docs/BENCHMARKS.md](docs/BENCHMARKS.md) on your machine. Measured CEGIS profile across the 5 built-in production incidents (`open-weight` track, `1,243 tok/s` avg peak / `1,258 tok/s` max, **5/5 verified winners**, **15.4x** avg speedup, **92.3%** avg cost saved):

| Scenario ID | Domain | Rounds & Resolution | Winner (TAP) | Measured Wall | Causal 45 tok/s (`estimateFrontierBaseline`) |
|---|---|---|---|---:|---:|
| `webhook-idempotency` | Payments / Concurrency | 2 rounds: `surgical` adds `inflight` map, leaks on error -> R2 adds `try/finally` eviction | `cegis_repair` (`5/5`) | `1,051 ms` (`~1.1s`) | `15,662 ms` (`14.9x`, `92.3%` saved) |
| `rate-limiter-drift` | API Gateway / Clocks | 2 rounds: `surgical` caps capacity, fails negative NTP skew -> R2 clamps `Math.max(0, dt)` | `cegis_repair` (`5/5`) | `949 ms` (`~0.9s`) | `15,818 ms` (`16.7x`, `92.2%` saved) |
| `sse-chunk-parser` | Streaming / TCP Framing | 2 rounds: split `\r\n\r\n` & partial UTF-8 JSON frames -> R2 stateful line buffer | `cegis_repair` (`5/5`) | `1,114 ms` (`~1.1s`) | `19,218 ms` (`17.3x`, `92.6%` saved) |
| `sql-null-filter` | Query Compiler / Safety | 1 round: `IS NULL` + `1 = 0` + strict identifier quoting (passes R1 cleanly) | `surgical` (`5/5`) | `634 ms` (`~0.6s`) | `10,487 ms` (`16.5x`, `92.4%` saved) |
| `dag-scheduler-lock` | Async Orchestration | 1 round: fast error propagation on shared parent rejection (passes R1 cleanly) | `adversarial` (`4/4`) | `858 ms` (`~0.9s`) | `10,064 ms` (`11.7x`, `91.8%` saved) |

> *Aggregate 5-scenario sweep: `4,606 ms` total Flashpoint wall time vs `71,249 ms` causal 45 tok/s baseline (`~46–54s` per incident under serialized 3-way round-trip fan-out); `$0.011136` total vs `$0.144015` closed frontier (`92.3%` cost saved); `3` CEGIS Round-2 repairs triggered.*

---

## Terminal CLI (`flashpoint`) & CI SHA-256 Attestations

```bash
./bin/flashpoint.mjs list
./bin/flashpoint.mjs race rate-limiter-drift --mode nexus-auto
./bin/flashpoint.mjs mutate ./target.mjs --write
./bin/flashpoint.mjs fix ./target.mjs ./target.test.mjs --mode open-weight --write
./bin/flashpoint.mjs ci webhook-idempotency --attest receipt.json --report postmortem.md
./bin/flashpoint.mjs verify-receipt receipt.json
./bin/flashpoint.mjs ci webhook-idempotency --tier spot --attest receipt.json
./bin/flashpoint.mjs ci sql-null-filter --lora accounts/my-org/models/cwe-repair-lora --attest receipt.json
./bin/flashpoint.mjs ci ./target.mjs ./target.test.mjs --attest receipt.json --json
./bin/flashpoint.mjs mcp
./bin/flashpoint.mjs nexus-config --harness all --mode nexus-auto --tier spot --lora accounts/my-org/models/cwe-repair-lora
```

- **`flashpoint fix <targetFile> <testFile>` (Offline & Live Parity)**: Repairs local ESM modules via live Fireworks inference when `FIREWORKS_API_KEY` is set or **offline** via `src/sandbox/synthesizer.mjs` when running without an API key, refusing `--write` unless `winner.passedAll === true`.
- **`flashpoint ci --attest receipt.json --report postmortem.md`**: Runs the 2-round CEGIS verification gate on any scenario or local `<targetFile> <testFile>`, writes a canonical SHA-256 verification attestation JSON receipt (`servingTier`, `loraAdapter`, `buggyCodeSha256`, `baselineTestsSha256`, `verifiedPatchSha256`, `bundleSha256`) plus an optional PR-ready Markdown incident postmortem (`--report`), and exits `0` only if `winner.passedAll === true`.
- **`flashpoint verify-receipt <receipt.json> [--target <file>] [--tests <file>] [--patch <file>]`**: Cryptographically recomputes and validates `bundleSha256`, `attestationId`, and any supplied source file SHA-256 digests (`POST /api/attestation/verify` over HTTP), exiting non-zero on tampered or unverified receipts.
- **`flashpoint nexus-config --tier <ultrafast|spot> --lora <accounts/.../models/...>`**: Exports ready-to-run harness configs and `/v1` cURL snippets pre-configured with `flashpoint/cegis-spot` and Serverless LoRA metadata when specified.
- **Live 5-Incident Fleet Sweep & Team ROI Simulator**: In the Workbench UI (**5-incident suite & ROI** tab), click **Run 5-incident suite** to stream `POST /api/benchmark` across all 5 scenarios row-by-row and model monthly/annual spend and engineering hours saved (`25–2,500` verified repairs/day).

---

## Native MCP Server (`flashpoint mcp`)

Flashpoint includes a zero-dependency **Model Context Protocol (MCP)** JSON-RPC 2.0 server (`src/mcp/server.mjs`) over clean `stdio` (auto-supporting newline-delimited JSON-RPC and `Content-Length` framing) exposing 4 tools:

1. `flashpoint_cegis_fix` — Run 2-round CEGIS verification (accepts optional `servingTier: "ultrafast" | "spot"` and `loraModel: "accounts/<org>/models/<adapter>"`) and return the winning diff, patched source, `cegisRepair` (if triggered), `servingTier`, `loraAdapter`, SHA-256 `attestation`, and PR-ready `postmortemMarkdown`.
2. `flashpoint_verify_sandbox` — Execute `{ code, testCode, timeoutMs }` inside the isolated Node TAP sandbox.
3. `flashpoint_mutate_fault` — Inject a deterministic test-breaking semantic fault for verification testing.
4. `flashpoint_nexus_route` — Score AST complexity and return Fireworks Nexus lane routing and cost comparison (accepts optional `servingTier` and `loraModel`).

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
- `x-flashpoint-execution-mode` (`live`, `replay`, or `replay-fallback` if a supplied live API key failed across all lanes)
- `x-flashpoint-fallback-reason` (present when `replay-fallback` occurs)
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

- [Measured 5-Scenario Benchmark Sweep](docs/BENCHMARKS.md)
- [Architecture & Latency Math](docs/ARCHITECTURE.md)
- [Buildathon Submission](docs/SUBMISSION.md)
- [2-Minute Demo Script](docs/DEMO_SCRIPT.md)
- [Technical Spec](SPEC.md)
- [Session Continuity & Pickup Guide](docs/SESSION_CONTINUITY.md)

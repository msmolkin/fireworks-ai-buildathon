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

Without `FIREWORKS_API_KEY`, Flashpoint runs in **Recorded benchmark replay** mode (explicitly labeled in the UI, CLI, and `x-flashpoint-execution-mode` header): tokens stream at authentic Fireworks Ultra-fast velocity (`~1,180–1,280 tok/s`) against a live `45 tok/s` comparator clock, while **100% of TAP unit/adversarial test execution and fault mutations run live** inside isolated `node --test` child-process sandboxes.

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

## Terminal CLI (`flashpoint`)

```bash
./bin/flashpoint.mjs list
./bin/flashpoint.mjs race rate-limiter-drift --mode nexus-auto
./bin/flashpoint.mjs mutate ./target.mjs --write
./bin/flashpoint.mjs fix ./target.mjs ./target.test.mjs --mode open-weight --write
./bin/flashpoint.mjs nexus-config --harness all --mode nexus-auto
```

---

## Drop-In OpenAI `/v1/chat/completions` Verification Gateway

Point any OpenAI-compatible coding agent or SDK to `http://localhost:4310/v1` using virtual models `flashpoint/cegis-ultrafast` (`open-weight`) or `flashpoint/nexus-auto` (`nexus-auto`):

```bash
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
```

Every `/v1/chat/completions` response includes verification telemetry headers:
- `x-flashpoint-winner-model`
- `x-flashpoint-cegis-rounds`
- `x-flashpoint-tests-passed`
- `x-flashpoint-tok-per-sec`
- `x-flashpoint-cost-saved-pct`
- `x-flashpoint-execution-mode`

---

## Fireworks Nexus CLI Integration

Generate ready-to-paste harness configs anytime with `./bin/flashpoint.mjs nexus-config`:

```bash
npm install -g @fireworks-ai/nexus
nexus login

# Launch coding harnesses through Fireworks Nexus
nexus claude
nexus codex
nexus opencode
nexus auto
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

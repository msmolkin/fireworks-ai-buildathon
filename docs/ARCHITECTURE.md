# Flashpoint Architecture & Systems Analysis

## 1. Mathematical Analysis: Why `1,200+ tok/s` Crosses the CEGIS Phase Boundary

Let a 2-round Counterexample-Guided Inductive Synthesis (CEGIS) loop consist of:
- **Round 1 Parallel Speculative Fan-Out ($N = 3$ lanes)**:
  - Lane A (`surgical`): $L_1^{\text{surg}} \approx 480$ tokens
  - Lane B (`hardened`): $L_1^{\text{hard}} \approx 620$ tokens
  - Lane C (`adversarial`): $L_1^{\text{adv}} \approx 540$ tokens
  - Critical-path Round-1 token depth: $L_1 = \max(L_1^{\text{surg}}, L_1^{\text{hard}}, L_1^{\text{adv}}) \approx 650$ tokens (sum across lanes $\approx 1{,}640$ tokens).
- **Round 1 Sandbox Verification ($T_{\text{sbx},1}$)**:
  - Parallel child-process `node --test --test-reporter=tap` execution over baseline + adversarial suites: $T_{\text{sbx},1} \approx 120\text{ ms}$.
- **Round 2 Conditional Counterexample Micro-Repair ($L_2$)**:
  - Triggered when `surgical` passes 100% of `baselineTests` but fails a counterexample in `adversarialTests`.
  - Fed with the exact TAP failing case name and diagnostic: $L_2 \approx 380$ tokens.
- **Round 2 Sandbox Re-Verification ($T_{\text{sbx},2}$)**:
  - Re-runs baseline + adversarial TAP suites on `repairedCode`: $T_{\text{sbx},2} \approx 95\text{ ms}$.

### Critical-Path Wall-Clock Equation

For an inference tier with time-to-first-token $\text{TTFT}$ (ms) and sustained decode throughput $R$ (tok/s), total 2-round CEGIS wall time under parallel Round-1 execution is:

$$T_{\text{CEGIS}}(R) = \underbrace{\left(\text{TTFT} + \frac{1000 \cdot L_1}{R}\right)}_{\text{Round 1 Fan-Out}} + T_{\text{sbx},1} + \underbrace{\left(\text{TTFT} + \frac{1000 \cdot L_2}{R}\right)}_{\text{Round 2 Repair}} + T_{\text{sbx},2}$$

Substituting measured system parameters from `src/contracts.mjs`:

1. **Legacy Closed Frontier Baseline ($R = 45\text{ tok/s}$, $\text{TTFT} = 620\text{ ms}$, $2$ causal rounds)**:
   - Causal critical-path equation (`estimateFrontierBaseline` with $L_1 + L_2 = 1{,}030$ causal tokens):
     $$T_{\text{gen}}(45) = 2 \times 620 + \frac{1000 \times 1030}{45} \approx 24{,}129\text{ ms}$$
     Across the 5 measured incidents in [docs/BENCHMARKS.md](BENCHMARKS.md) (varying per-scenario causal tokens and 1–2 causal rounds), `estimateFrontierBaseline` yields **`10,064 ms – 19,218 ms`** per scenario (**`71,249 ms`** total).
   - Serialized 3-way round-trip fan-out at `45 tok/s` ($2{,}020$ total tokens across all lanes + Round 2):
     $$T_{\text{CEGIS}}^{\text{serialized}}(45) \approx 46{,}100\text{ ms} - 54{,}000\text{ ms}$$
   - At `45 tok/s`, **99.5%** of wall time is LLM token waiting; developers context-switch out of flow after `~2–5s`.

2. **Fireworks Ultra-fast ($R \approx 1{,}180 - 1{,}240\text{ tok/s}$, $\text{TTFT} \approx 48 - 62\text{ ms}$)**:
   - Round 1 parallel fan-out ($L_1 \approx 650$ tokens at `~1,180–1,240 tok/s`): `~55 ms + ~520 ms = ~575 ms`
   - Sandbox R1: `~120 ms`
   - Round 2 repair ($L_2 \approx 380$ tokens at `1,240 tok/s`): `~48 ms + ~306 ms ≈ ~354 ms` (skipped when Round 1 passes 100%, as in `sql-null-filter` and `dag-scheduler-lock`)
   - Sandbox R2: `~95 ms`
   - **Measured 5-Scenario Sweep (`docs/BENCHMARKS.md`)**: **`634 ms – 1,114 ms`** per scenario (**`4,606 ms`** total vs **`71,249 ms`** causal 45 tok/s baseline, **`15.4x` average speedup**, **`1,243 tok/s` avg peak / `1,258 tok/s` max**).

### Amdahl's Law Observation
Notice that at `1,240 tok/s`, inference generation (`~830–930 ms`) and real TAP sandbox verification (`~215 ms`) enter the same order of magnitude. Making inference any slower immediately explodes past the 2-second interactive threshold; making it `1,200+ tok/s` makes **empirical formal-style counterexample repair feel instantaneous**.

### Unit Economics (`src/contracts.mjs`)

| Model / Router | Track | Target tok/s | TTFT (ms) | Input $/1M | Output $/1M |
|---|---|---:|---:|---:|---:|
| `deepseek-v4p1-flash-1017-ultrafast` | Open-weight | `1,240` | `48` | `$0.25` | `$0.65` |
| `kimi-k3p1-pro-ultrafast` | Open-weight | `1,180` | `56` | `$0.45` | `$1.25` |
| `glm-fast-latest` | Open-weight | `960` | `62` | `$0.30` | `$0.90` |
| `deepseek-flash-latest` | Open-weight | `890` | `64` | `$0.20` | `$0.55` |
| `auto` (Fireworks Nexus Auto) | Nexus Auto | `780` | `74` | `$0.85` | `$2.40` |
| `frontier-45tps` (Comparator) | Closed Baseline | `45` | `620` | `$3.00` | `$15.00` |

Running 3 parallel Ultra-fast lanes + optional Round-2 repair costs **`$0.001826–$0.002517`** per verified incident in the 5-scenario sweep (**`$0.011136`** total vs **`$0.144015`** closed frontier at `$3/$15` per 1M tokens—**`92.3%` average cost saved**).

---

## 2. Fireworks Nexus AST Difficulty Routing & Pareto Selection

```mermaid
flowchart LR
    Input["buggyCode + baselineTests + stackTrace"] --> AST["AST / Lexical Complexity Analyzer\n(src/nexus/router.mjs)"]
    AST -->|"mode = open-weight"| OW["All 4 lanes -> Fireworks Open-Weight Ultra-fast"]
    AST -->|"mode = nexus-auto"| NA["Hardened lane -> model: auto (Nexus Auto)\nSurgical / Breaker / R2 -> Open-Weight Ultra-fast"]
    OW --> Race["Speculative Race Engine (src/nexus/racer.mjs)"]
    NA --> Race
    Race --> Pareto["Pareto Winner Selector"]
```

### Complexity Scoring Signals
`routeIncident` inspects the incident payload deterministically (`score` in `0..100`) using:
- Line count and estimated prompt token budget
- Asynchronous and concurrency primitives (`async`, `await`, `Promise`, `Map`, `Set`, `setTimeout`, `inflight`, `lock`)
- Security and query-safety signals (`SQL`, `WHERE`, `IN`, identifier interpolation)
- Cyclomatic branching (`if`, `else`, `switch`, `try`, `catch`, `finally`, ternary operators)

### Pareto Winner Selection
After Round 1 and conditional Round 2 complete, candidates are ranked strictly in order:
1. **`passedAll === true`**: 100% pass across both `baselineTests` and `adversarialTests`
2. **Highest `totalTestsPassed`** (fallback tiebreaker if no candidate achieves 100%)
3. **Minimum `diff.changedLines`**: rewards surgical, minimal-blast-radius patches over sweeping rewrites (which is why repaired `surgical` patches frequently beat larger `hardened` rewrites once Round 2 closes the adversarial gap!)
4. **Minimum total latency (`generationMs + sandboxMs`)**

---

## 3. Isolated Node TAP Sandbox & Fault Mutator

### Ephemeral Workspace & Stripped Environment (`src/sandbox/runner.mjs`)
1. Creates a unique temporary directory via `fs.mkdtemp(path.join(os.tmpdir(), "flashpoint-sbx-"))`.
2. Writes `package.json` (`{"type":"module"}`), `target.mjs`, and `suite.test.mjs`.
3. Spawns `process.execPath` with `["--test", "--test-reporter=tap", "suite.test.mjs"]` and a stripped environment `{ PATH: process.env.PATH || "", NODE_NO_WARNINGS: "1" }`.
   - Host secrets such as `FIREWORKS_API_KEY`, `ANTHROPIC_API_KEY`, and `OPENAI_API_KEY` are **never** passed to evaluated candidate code.
4. Enforces a **`2,500 ms` wall-clock timeout** so infinite loops, deadlocks, or unrejected promises terminate reliably and report `timedOut: true`.
5. Parses top-level TAP assertions cleanly without double-counting nested subtests, and removes `tmpDir` in `finally`.

### Deterministic Fault Mutator (`src/sandbox/mutator.mjs`)
For live demonstrations (`POST /api/sandbox/mutate` and `flashpoint mutate`), `mutateCode` scans for deterministic semantic patterns (e.g., `===` -> `!==`, `>=` -> `>`, `<=` -> `<`, lock cleanup deletion, `Math.max` clamp removal) and returns `{ mutated, mutatedCode, description, lineNumber, diff }` computed via pure-JS LCS line diff (`src/sandbox/diff.mjs`).

### Offline Custom AST Fault-Repair Synthesizer (`src/sandbox/synthesizer.mjs`)
When a developer submits custom `buggyCode` + `baselineTests` (or modified built-in scenarios) via the Workbench `Custom module & test` starter, `flashpoint fix <target> <test>`, `flashpoint ci <target> <test>`, `/v1/*`, or MCP `flashpoint_cegis_fix` without `FIREWORKS_API_KEY`, `generateHeuristicRepairs` and `synthesizeOfflineCandidates` generate candidate single-line AST/operator repairs (guard bypass removals, `// [fault]` / `finally` cleanup restorations, boundary operators `>` <-> `>=` and `<` <-> `<=`, equality inversions, off-by-one increments, `Math.min`/`Math.max` clamps, and `Math.max(0, dt)` timestamp guards) and evaluate up to 24 priority-ordered candidates in parallel batches of 4 inside `verifier.runBaseline` to synthesize verified local candidates cleanly.

---

## 4. Dual-Protocol Verification Gateways, Native MCP Server & CI Attestations

Flashpoint exposes four verification interfaces over the same `runSpeculativeRace` engine (`src/server.mjs`, `src/mcp/server.mjs`, `bin/flashpoint.mjs`):

- **Workbench & Fleet Benchmark SSE (`POST /api/race`, `POST /api/benchmark`)**:
  - `POST /api/race` streams granular `route`, `baseline`, `token`, `lane_verified`, `cegis_repair`, and `complete` events (including `attestation`) to the browser UI.
  - `POST /api/benchmark` runs a live 5-incident fleet sweep (`suite_start`, `scenario_start`, `scenario_complete`, `suite_complete`, propagating `servingTier`, `routingMode`, and `executionMode`) powering the Workbench **5-incident suite & ROI** simulator.
- **Dual-Protocol `/v1` Verification Gateways (`GET /v1/models`, `POST /v1/chat/completions`, `POST /v1/messages`)**:
  - Allows any OpenAI-compatible client (`/v1/chat/completions`) or Anthropic Messages client (`/v1/messages`, JSON + SSE `message_start`/`content_block_start`/`content_block_delta`/`content_block_stop`/`message_delta`/`message_stop`) to select `flashpoint/cegis-ultrafast`, `flashpoint/cegis-spot`, or `flashpoint/nexus-auto` and audit verification proof via `x-flashpoint-*` headers including `x-flashpoint-serving-tier`, optional `x-flashpoint-lora-adapter`, and `x-flashpoint-attestation-sha256`.
- **Native MCP Server (`./bin/flashpoint.mjs mcp`, `src/mcp/server.mjs`)**:
  - Speaks JSON-RPC 2.0 Model Context Protocol (`2024-11-05`) over clean stdio (newline-delimited and `Content-Length` framing) exposing 4 tools: `flashpoint_cegis_fix`, `flashpoint_verify_sandbox`, `flashpoint_mutate_fault`, and `flashpoint_nexus_route` (with optional `servingTier` and `loraModel` arguments on `flashpoint_cegis_fix` and `flashpoint_nexus_route`, and `attestation` / `cegisRepair` output in `flashpoint_cegis_fix`).
  - Integrates with Fireworks Nexus CLI (`curl -fsSL https://nexus.fireworks.ai/install.sh | bash`) and Claude Code (`claude mcp add flashpoint -- node ./bin/flashpoint.mjs mcp`), with `./bin/flashpoint.mjs nexus-config --tier <ultrafast|spot> --lora <accounts/.../models/...>` generating Spot/LoRA-aware `/v1` snippets.
- **SHA-256 Attestation Receipts (`src/nexus/attestation.mjs`, `flashpoint ci --attest`)**:
  - Generates canonical SHA-256 digests (`buggyCodeSha256`, `baselineTestsSha256`, `verifiedPatchSha256`, `bundleSha256`), `servingTier`, `loraAdapter`, and `attestationId` (`fp_att_<16 hex>`), incorporating `servingTier`/`loraAdapter` into `bundleSha256` whenever Spot or LoRA is active. Writable to disk via `./bin/flashpoint.mjs ci [scenarioId | <targetFile> <testFile>] --attest receipt.json` or downloadable from the Workbench UI.

---

## 5. Public Repositories

- Primary Mirror: `https://www.smolkin.org/git/gemini-scratch.git`
- Project Showcase Mirror: `https://www.smolkin.org/git/flashpoint.git`

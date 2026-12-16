# Fireworks Ultrafast Buildathon Submission — Flashpoint

## 1. Project Overview & Intended User

**Project Name**: Flashpoint  
**One-Line Pitch**: Sub-2-second 2-round Counterexample-Guided Inductive Synthesis (CEGIS) incident patch racer, isolated Node TAP sandbox verifier, and drop-in OpenAI `/v1` Fireworks Nexus verification gateway.

**Problem Statement**:  
At legacy `~45 tok/s` inference speeds, running a multi-step verification loop—generating competing patches, synthesizing adversarial edge-case tests, executing tests, and feeding failing counterexamples back into a repair round—takes **46–54 seconds**. As a result, developers and coding agents fall back to single-shot unverified completions that frequently pass happy-path unit tests while introducing subtle concurrency, rollback, or boundary regressions.

**What Flashpoint Delivers**:  
Flashpoint exploits **Fireworks Ultra-fast (`1,200+ tok/s`)** and **Fireworks Nexus** to execute a full **2-round CEGIS verification loop in `< 2.0 seconds`** (`~1.1s–1.65s` target critical path, ~95% lower cost):
1. **Round 1 Parallel Speculative Fan-Out**: Simultaneously streams 3 specialized lanes (`surgical`, `hardened`, and `adversarial` counterexample generator).
2. **Parallel Isolated TAP Verification**: Runs both baseline tests and the Breaker's adversarial tests inside ephemeral `node --test --test-reporter=tap` child-process sandboxes.
3. **Round 2 Conditional CEGIS Micro-Repair**: Whenever the fast `surgical` patch passes 100% of baseline tests but is caught by an adversarial counterexample (e.g., poisoned inflight lock on transient gateway error in `webhook-idempotency`, or negative NTP clock skew in `rate-limiter-drift`), Flashpoint feeds the exact failing TAP diagnostic back to `deepseek-v4p1-flash-1017-ultrafast` for immediate Round-2 repair and re-verification.
4. **Pareto Winner Selection & Drop-In Gateway**: Selects the minimal, 100%-verified diff and returns it via an interactive single-screen Workbench UI, a Terminal CLI (`bin/flashpoint.mjs`), or an OpenAI-compatible `/v1/chat/completions` gateway (`flashpoint/cegis-ultrafast`, `flashpoint/nexus-auto`).

**Intended User**:
- Backend and platform engineers resolving high-severity production incidents who want mathematically/empirically verified minimal diffs before merging.
- AI coding-agent users (Claude Code, Codex CLI, OpenCode, or custom OpenAI SDK agents) who want a drop-in `/v1` verification proxy that rejects fragile single-shot patches automatically.

---

## 2. Track & Model Category Coverage

Flashpoint explicitly supports **both** Fireworks Ultrafast Buildathon tracks via an explicit routing switch (`open-weight` vs `nexus-auto`) in the Workbench UI, Terminal CLI (`--mode`), `/api/race`, and `/v1/chat/completions` virtual models:

### A. Open-Weight Only Track (`--mode open-weight` / `flashpoint/cegis-ultrafast`)
All inference is strictly restricted to Fireworks open-weight Ultra-fast and fast routers (`openWeight: true` in `src/contracts.mjs`):
- **Lane A (`surgical`)**: `accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast` (`1,240 tok/s` target, `48 ms` TTFT)
- **Lane B (`hardened`)**: `accounts/fireworks/routers/kimi-k3p1-pro-ultrafast` (`1,180 tok/s` target, `56 ms` TTFT)
- **Lane C (`adversarial`)**: `accounts/fireworks/routers/glm-fast-latest` (`960 tok/s` target, `62 ms` TTFT)
- **Round-2 (`cegis_repair`)**: `accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast`
- Additional catalog router: `accounts/fireworks/routers/deepseek-flash-latest` (`890 tok/s` target, `64 ms` TTFT)

### B. Nexus Auto Track (`--mode nexus-auto` / `flashpoint/nexus-auto`)
Combines open-weight Ultra-fast speed with **Fireworks Nexus Auto** (`model: "auto"`):
- **AST/Lexical Complexity Router** (`src/nexus/router.mjs`) scores incident code (`0..100`) on line count, `async`/`await`/`Promise` concurrency primitives, `Map`/lock state, SQL/security signals, and cyclomatic branching.
- Routes high-rigor architectural hardening (`hardened`) through **Fireworks Nexus Auto** (`model: "auto"`), while keeping fast `surgical`, `adversarial`, and `cegis_repair` lanes on open-weight Ultra-fast routers.

---

## 3. Verified Fireworks Nexus & Ultra-Fast Integration Details

- **Endpoint**: `https://api.fireworks.ai/inference/v1/chat/completions` (streaming SSE `stream: true`) and `GET /models` key verification (`/api/nexus/ping`).
- **Authentication Headers**: Forwards `Authorization: Bearer <FIREWORKS_API_KEY>` and `X-Fireworks-Api-Key: <FIREWORKS_API_KEY>`. Optional `x-anthropic-api-key` and `x-openai-api-key` headers are forwarded **exclusively** when `model === "auto"`.
- **OpenAI Verification Gateway (`/v1/models`, `/v1/chat/completions`)**: Drop-in replacement base URL (`http://localhost:4310/v1`) emitting verification telemetry headers:
  - `x-flashpoint-winner-model`
  - `x-flashpoint-cegis-rounds`
  - `x-flashpoint-tests-passed`
  - `x-flashpoint-tok-per-sec`
  - `x-flashpoint-cost-saved-pct`
  - `x-flashpoint-execution-mode`
- **Fireworks Nexus CLI Config Exporter**: `flashpoint nexus-config` (and `POST /api/nexus/config`) generates ready-to-run commands and config files for `@fireworks-ai/nexus` (`nexus login`, `nexus claude`, `nexus codex`, `nexus opencode`, `nexus auto`).

---

## 4. Public Repositories

- **Primary Mirror**: `https://www.smolkin.org/git/gemini-scratch.git`
- **Project Showcase Mirror**: `https://www.smolkin.org/git/flashpoint.git`

*(Zero credentials or personal tokens are stored in any repository file.)*

---

## 5. Transparent Operational Limits & Guarantees

1. **Live Fireworks API vs. Recorded Benchmark Replay**:
   - When `FIREWORKS_API_KEY` is provided (via environment variable or session memory), Flashpoint streams live SSE completions from Fireworks Ultra-fast and Nexus Auto routers, measuring real `ttftMs`, `tokensGenerated`, and `tokPerSec`, with automatic graceful fallback to recorded candidates if an upstream network/API error occurs (recorded in `fallbackReason`).
   - When no `FIREWORKS_API_KEY` is configured (or `--replay` is selected), Flashpoint explicitly labels execution as **`Recorded benchmark replay`** in the Workbench UI, CLI output, and `x-flashpoint-execution-mode` HTTP header. Candidate token streams are paced at Fireworks Ultra-fast velocity (`~1,180–1,280 tok/s`) against a live `45 tok/s` comparator clock, while **100% of TAP verification tests and live fault mutations execute genuinely** in Node.js child-process sandboxes.
2. **`2,500 ms` Isolated Node TAP Sandbox Scope**:
   - Every candidate evaluation creates a fresh temporary directory via `fs.mkdtemp(path.join(os.tmpdir(), "flashpoint-sbx-"))`, writes `{"type":"module"}` + `target.mjs` + `suite.test.mjs`, and spawns `node --test --test-reporter=tap suite.test.mjs` with a stripped environment (`{ PATH: process.env.PATH, NODE_NO_WARNINGS: "1" }`) so `FIREWORKS_API_KEY` and host secrets are never exposed to evaluated code.
   - Each sandbox invocation enforces a hard **`2,500 ms` wall-clock timeout** so infinite loops or unresolved promises terminate safely.
   - Current sandbox scope targets self-contained Node.js ESM (`>= 22.0.0`) modules and `node:test` suites without external npm network installs inside the ephemeral directory.

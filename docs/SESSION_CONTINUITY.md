# Session Continuity & Pickup Guide (`docs/SESSION_CONTINUITY.md`)

This document captures the full engineering history, architectural contracts, audit fixes, and verification state of **Flashpoint (`flashpoint-nexus`)** so an agent or developer cloning this repository on another server can pick up seamlessly with zero lost context.

---

## 1. Quick Pickup Checklist (First 60 Seconds on Server)

Requires **Node.js `>= 22.0.0`** (pure ESM, zero external runtime npm dependencies).

```bash
# 1. Verify git author identity (per AGENTS.md)
git config user.name "SmolkAI"
git config user.email "ai@smolkapps.com"

# 2. Run the full 73-test automated suite (unit, TAP sandbox, MCP, CLI, HTTP/SSE E2E)
npm test

# 3. Run the 5-scenario 2-round CEGIS benchmark suite
npm run bench

# 4. Start the Workbench UI + OpenAI & Anthropic /v1 Verification Gateways (port 4310)
npm start
```

To switch from **Recorded benchmark replay** (default when `FIREWORKS_API_KEY` is unset) to **Live Fireworks Ultra-fast & Nexus Auto inference**:

```bash
cp .env.example .env
# Set FIREWORKS_API_KEY=fw_... in .env (or pass via Authorization / X-Fireworks-Api-Key / UI key drawer)
npm start
```

---

## 2. Complete Build & Audit History

### Wave 1 — Core 2-Round CEGIS Engine, TAP Sandbox & Workbench
- **2-Round CEGIS Racer (`src/nexus/racer.mjs`)**: Parallel Round-1 fan-out (`surgical`, `hardened`, `adversarial` breaker) verified inside ephemeral `node --test --test-reporter=tap` child-process sandboxes (`src/sandbox/runner.mjs`, stripped environment, `2,500 ms` hard kill timer), followed by automatic Round-2 counterexample micro-repair whenever `surgical` passes baseline tests (`100%`) but fails synthesized adversarial tests.
- **5 Built-In Production Incidents (`src/scenarios/*.mjs`)**:
  1. `webhook-idempotency` — Concurrent Stripe webhook double-charge & poisoned error-lock race (triggers 2-round CEGIS: `3/5 -> 5/5`).
  2. `rate-limiter-drift` — Token bucket burst overflow & negative NTP clock-skew jump (triggers 2-round CEGIS: `4/5 -> 5/5`).
  3. `sse-chunk-parser` — Split TCP chunk & `\r\n\r\n` SSE JSON framing corruption (triggers 2-round CEGIS: `4/5 -> 5/5`).
  4. `sql-null-filter` — Parameterized SQL `NULL`, empty `IN ()` (`1 = 0`), and identifier escaping (1-round clean: `5/5`).
  5. `dag-scheduler-lock` — Async diamond-dependency DAG deadlock on shared parent rejection (1-round clean: `4/4`).
- **Live Fault Mutator (`src/sandbox/mutator.mjs`)**: Deterministically injects single-line semantic bugs (`listCandidateMutations` selects a baseline-breaking fault when `testCode` is provided).

### Wave 2 — Anthropic `/v1/messages`, Native MCP Server, Offline AST Synthesizer & SHA-256 Receipts
- **Dual-Protocol Verification Gateways (`src/server.mjs`)**:
  - OpenAI-compatible: `GET /v1/models`, `POST /v1/chat/completions` (JSON + SSE).
  - Anthropic-compatible: `POST /v1/messages` (JSON + standard Anthropic SSE `message_start` / `content_block_delta` / `message_stop`) for `nexus claude` and Anthropic SDK clients.
  - Emits `x-flashpoint-winner-model`, `x-flashpoint-cegis-rounds`, `x-flashpoint-tests-passed`, `x-flashpoint-tok-per-sec`, `x-flashpoint-cost-saved-pct`, `x-flashpoint-execution-mode`, `x-flashpoint-serving-tier`, `x-flashpoint-lora-adapter` (when set), and `x-flashpoint-attestation-sha256`.
- **Native Stdio MCP Server (`src/mcp/server.mjs`, `./bin/flashpoint.mjs mcp`)**:
  - JSON-RPC 2.0 (`2024-11-05`) auto-detecting both NDJSON and `Content-Length:` framing, exposing `flashpoint_cegis_fix`, `flashpoint_verify_sandbox`, `flashpoint_mutate_fault`, and `flashpoint_nexus_route`.
- **Offline Heuristic AST Fault-Repair Synthesizer (`src/sandbox/synthesizer.mjs`)**:
  - Repairs custom JS modules (up to 24 priority-ordered single-line heuristic candidates verified in batches of 4 against `node:test`) so `Custom module & test`, `flashpoint fix`, `flashpoint ci`, and MCP `flashpoint_cegis_fix` work end-to-end even without an API key.
- **Cryptographic SHA-256 Attestation Receipts (`src/nexus/attestation.mjs`)**:
  - Deterministic `fp_att_<16hex>` bundle digests emitted by `/api/race`, `/v1/*`, UI `Download receipt`, and `./bin/flashpoint.mjs ci --attest <file>`.
- **Live 5-Incident Fleet Sweep (`POST /api/benchmark`) & Team ROI Simulator**:
  - Streams all 5 scenarios over SSE and powers the interactive `25–2,500 repairs/day` savings slider in the `5-incident suite & ROI` tab.

### Wave 3 — Threshold-Aware `Nexus Auto` UX & Static Cache Hardening
- **`nexusDecision` Escalation Engine (`src/nexus/router.mjs`, `POST /api/nexus/route`)**:
  - `NEXUS_AUTO_ESCALATION_THRESHOLD = 70`: incidents scoring `>= 70/100` escalate Lane B via `model: "auto"` while keeping `~74%` of tokens on open-weight Ultra-fast; incidents scoring `< 70/100` (e.g., `sql-null-filter` at `64/100`) report `100%` open-weight retention (`$0` frontier spend).
- **Always-Visible `#nexus-route-strip` & Auto-Re-Race Comparison**:
  - Toggling `Open-weight only` <-> `Nexus Auto` updates `#nexus-route-strip` immediately when idle, automatically re-races and renders a side-by-side `Measured comparison:` line when a race has already completed, and provides a 1-click `Compare both tracks` button.
- **No-Cache Static Assets**: `serveStaticAsset` sends `Cache-Control: no-cache, must-revalidate` alongside versioned `?v=1.3.0` ES module imports.

### Wave 4 — December 2026 Fireworks AI Releases Integration
- **Expanded Spot Tier (`50% off` Standard)**:
  - Wired `accounts/fireworks/routers/deepseek-v4p1-flash-1017-us-spot`, `accounts/fireworks/routers/kimi-k3p1-pro-us-spot`, and `accounts/fireworks/routers/glm-5p3-us-spot`, virtual gateway model `flashpoint/cegis-spot`, UI `Spot CI (50% off)` toggle, CLI `--tier spot`, and automatic live HTTP `429`/`503` preemption retry back to Ultra-fast (`SPOT_PREEMPTION_FALLBACK_MAP`).
- **No-GPU Serverless LoRA (`accounts/{acct}/models/{lora}`)**:
  - Supported via `FIREWORKS_LORA_ADAPTER`, CLI `--lora`, API `loraModel`, and `#input-lora-model` in the Key Drawer at base per-token pricing (`$0` idle GPU).
- **Forge-cyber-1 (Dec 11, 2026) Transparent Pluggability**:
  - Detects CWE/security signals (e.g., `sql-null-filter`) and surfaces `securityAdvisory` routing to DeepSeek V4.1 Flash (Forge-cyber-1's open base) with pluggable Cyber Access Program / Serverless LoRA override.

### Multi-Agent Audit & Gate 1 / Gate 2 Hardening (`27f21fe..7b9cdc5`)
- Cleared `mutationNotice` on `startRace()` and prioritized `selectedLaneKey` / `winner` in `getSelectedPatchData()` so injected fault diffs never mask subsequent race winners.
- Preserved unmodified built-in 2-round CEGIS scenarios on `/v1` gateway calls while routing modified code/tests (including partial overrides omitting either `buggyCode` or `baselineTests`) cleanly without dropping scenario defaults (`test/gate2-regression.test.mjs`).
- Upgraded UI accent text/CTA contrast to WCAG AA (`--accent-ink: #C2360D`, `>= 4.5:1`), added `Round 1 Adversarial Breaker` TAP log output, live `#lora-validation-msg` feedback, `inert` background containment on `#key-drawer`, and `aria-selected` lane attributes.
- Enabled offline `./bin/flashpoint.mjs fix`, unified CLI/server SHA-256 attestation digests (`servingTier` + `loraAdapter`), added `delta.reasoning_content` live TTFT timing, and excluded `diff`/`patch`/`text` fences when extracting live `patchedCode`.

### Wave 5 — Live Model-Restriction Resilience, Cryptographic Receipt Verification & Postmortem Export
- **Live HTTP `403`/`404` Auto-Recovery via `model: "auto"` (`src/nexus/client.mjs`)**: When a live Fireworks API key lacks access to an explicit preview router or an un-warmed Serverless LoRA adapter (`HTTP 403`/`404`), `runLiveWithSpotFallback` automatically retries once against `model: "auto"` (`autoRouterFallback: true`) so live keys stay live instead of dropping straight to replay.
- **Explicit `replay-fallback` Transparency (`src/nexus/racer.mjs`, `src/server.mjs`, `bin/flashpoint.mjs`, `public/`)**: When a live API key was supplied (`executionMode !== "replay"`) yet all lanes fell back to recorded replay (e.g., `HTTP 401` / network failure), Flashpoint reports `executionMode: "replay-fallback"` + `x-flashpoint-fallback-reason` across HTTP headers, CLI output, and `#execution-mode-label`.
- **Cryptographic SHA-256 Receipt Verifier (`verifyVerificationAttestation`, `POST /api/attestation/verify`, `./bin/flashpoint.mjs verify-receipt`)**: Recomputes canonical `bundleSha256`, validates `attestationId`, and optionally verifies `buggyCode`, `baselineTests`, and `patchedCode` digests against disk/request artifacts, rejecting tampered receipts.
- **1-Click Incident Postmortem Markdown Export (`src/nexus/postmortem.mjs`, `POST /api/postmortem`, `--report`, `#btn-copy-postmortem`)**: Generates PR- and incident-review-ready Markdown postmortems across Web UI (`Copy postmortem`), CLI (`--report <file.md>`), HTTP API, and MCP (`postmortemMarkdown`).

---

## 3. Repository & Test Suite Map (`73/73` Passing)

| Layer | Key Files | Automated Tests |
|---|---|---|
| Shared Contracts & Models | `src/contracts.mjs`, `src/nexus/catalog.mjs` | `test/nexus.test.mjs`, `test/dec2026-releases.test.mjs` |
| AST Router & Exporter | `src/nexus/router.mjs`, `src/nexus/exporter.mjs` | `test/router-v3.test.mjs`, `test/nexus.test.mjs` |
| Streaming Client, Racer, Attestation & Postmortem | `src/nexus/client.mjs`, `src/nexus/racer.mjs`, `src/nexus/attestation.mjs`, `src/nexus/postmortem.mjs` | `test/nexus.test.mjs`, `test/audit-backend.test.mjs`, `test/interim-hardening.test.mjs` |
| HTTP/SSE & Dual `/v1` Server | `src/server.mjs` | `test/api.test.mjs`, `test/gateway-v2.test.mjs`, `test/gate2-regression.test.mjs`, `test/interim-hardening.test.mjs` |
| TAP Sandbox, Mutator & Synthesizer | `src/sandbox/runner.mjs`, `diff.mjs`, `mutator.mjs`, `verifier.mjs`, `synthesizer.mjs` | `test/sandbox.test.mjs`, `test/mcp-synthesizer.test.mjs` |
| 5 Production Incidents | `src/scenarios/*.mjs` | `test/sandbox.test.mjs`, `scripts/benchmark.mjs` |
| Native Stdio MCP Server | `src/mcp/server.mjs` | `test/mcp-synthesizer.test.mjs`, `test/audit-cli-mcp.test.mjs`, `test/interim-hardening.test.mjs` |
| Workbench Web UI (`y = 0`) | `public/index.html`, `public/css/styles.css`, `public/js/*.mjs` | `test/audit-frontend.test.mjs`, `test/interim-hardening.test.mjs` |
| Terminal CLI & Benchmarks | `bin/flashpoint.mjs`, `scripts/benchmark.mjs`, `docs/BENCHMARKS.md` | `test/cli.test.mjs`, `test/cli-v2.test.mjs`, `test/cli-dec2026.test.mjs`, `test/audit-cli-mcp.test.mjs`, `test/interim-hardening.test.mjs` |

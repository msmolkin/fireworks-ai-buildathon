# Flashpoint — 2-Minute HackerSquad Demo Script

**Total Runtime**: `2:00`  
**Setup Before Recording**:
- Terminal 1: `npm start` running on `http://localhost:4310` (with `FIREWORKS_API_KEY` exported for live mode, or replay badge visible if offline).
- Browser open directly at `http://localhost:4310` (`1440x900`, zero hero banner, workbench at `y = 0`).
- Terminal 2 ready in the repo root for CLI + `curl` commands.

---

## `0:00–0:20` — The Problem: Why `45 tok/s` Breaks Iterative Verification

**Visual**:
- Show the Flashpoint Workbench already loaded at `y = 0` with the `webhook-idempotency` scenario selected and the `45 tok/s` legacy clock comparator visible.

**Narration**:
> "Most AI coding agents run one prompt on a 45 token-per-second model, print a single diff, and leave you waiting 45 seconds before you discover a subtle race condition or rollback bug. With Fireworks Ultra-fast at over 1,200 tokens per second, Flashpoint turns that speed into a qualitative leap: full 2-round Counterexample-Guided Inductive Synthesis—generation, adversarial test breaking, and counterexample repair—under 2 seconds."

---

## `0:20–1:05` — 2-Round CEGIS Race & Caught Counterexample

**Visual**:
1. Click **Run 2-Round CEGIS Race** on `webhook-idempotency` (`open-weight` track).
2. Watch the live baseline TAP failure reproduce in `< 150 ms`.
3. Watch Round 1 stream 3 open-weight lanes in parallel (`deepseek-v4p1-flash-1017-ultrafast` Surgical, `kimi-k3p1-pro-ultrafast` Hardened, `glm-fast-latest` Adversarial Breaker) while the `45 tok/s` legacy bar crawls behind.
4. Highlight Lane A (`surgical`): it passes **100% of baseline tests**, **then gets caught** by the Breaker's adversarial gateway-error-plus-retry test because it leaked the `inflight` lock without a `finally` block!
5. Watch Round 2 trigger automatically: Flashpoint feeds the exact failing TAP counterexample back to `deepseek-v4p1-flash-1017-ultrafast`, repairs it with `try/finally`, re-verifies in the isolated Node TAP sandbox, and crowns the minimal 100%-green winner in under 2 seconds.

**Narration**:
> "In Round 1, three Ultra-fast open-weight lanes race in parallel. Look at the Surgical lane—it passes every baseline unit test, which is where normal agents stop. But our GLM Adversarial Breaker synthesized a transient gateway failure followed by a retry, catching a poisoned lock leak! Flashpoint feeds that exact TAP counterexample straight into Round 2, adds the missing `finally` cleanup, re-runs the real Node TAP sandbox, and delivers a 100% verified minimal diff in under 2 seconds—saving over 95% in inference cost."

---

## `1:05–1:35` — Live Fault Mutator + `/v1` Gateway + Terminal CLI `flashpoint fix`

**Visual**:
1. Click **Inject Fault** (`POST /api/sandbox/mutate`) in the Workbench to inject a live semantic mutation and show the immediate failing TAP report, OR run in Terminal 2:
   ```bash
   ./bin/flashpoint.mjs mutate /tmp/demo-target.mjs --write
   ./bin/flashpoint.mjs fix /tmp/demo-target.mjs /tmp/demo-target.test.mjs --write
   ```
2. Run a one-line `curl` against `http://localhost:4310/v1/chat/completions` with `"model": "flashpoint/cegis-ultrafast"` and point out the `x-flashpoint-*` verification response headers (`x-flashpoint-winner-model`, `x-flashpoint-cegis-rounds`, `x-flashpoint-tests-passed`, `x-flashpoint-tok-per-sec`).

**Narration**:
> "You can inject live semantic faults to prove the sandbox catches regressions on the spot, fix any local module and `node:test` suite from the terminal with `flashpoint fix`, or point any OpenAI-compatible agent to `/v1/chat/completions` and get verified patches back with `x-flashpoint-*` proof headers."

---

## `1:35–2:00` — Nexus Auto & Config Export

**Visual**:
1. Toggle the Workbench routing switch to **`Nexus Auto`** and run `rate-limiter-drift` (showing AST complexity routing `hardened` to `model: "auto"` alongside Ultra-fast lanes, catching NTP backward clock skew).
2. Open the **Nexus CLI Export** panel (or run `./bin/flashpoint.mjs nexus-config --mode nexus-auto`) showing ready-to-run `nexus claude`, `nexus codex`, `nexus opencode`, and `nexus auto` configs.

**Narration**:
> "Switch to Nexus Auto to combine Fireworks Nexus smart routing on high-complexity invariants with open-weight Ultra-fast speed on repairs, and export ready-to-run configs for Claude Code, Codex, and OpenCode. Flashpoint: sub-2-second verified patches powered by Fireworks Ultra-fast and Nexus."

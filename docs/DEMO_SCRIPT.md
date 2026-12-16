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

## `1:05–1:35` — Custom AST Synthesizer, CI SHA-256 Attestation & Dual-Protocol `/v1` Gateway

**Visual**:
1. Switch the scenario selector to **`Custom module & test`** (pre-populated `calculateTierDiscount` boundary bug) and click **Race CEGIS patches** (or **Inject Fault**), showing the offline AST synthesizer (`src/sandbox/synthesizer.mjs`) turn `2/3 failing` into `3/3 green` and clicking **Download receipt** (`flashpoint-attestation-*.json`).
2. In Terminal 2, run CI verification with a SHA-256 receipt (including `--tier spot` for 50%-off Spot CI) and test either gateway endpoint:
   ```bash
   ./bin/flashpoint.mjs ci webhook-idempotency --tier spot --attest /tmp/receipt.json
   ```
3. Toggle the Workbench **`Spot CI (50% off)`** switch in `#nexus-route-strip`, open the **`Fireworks key`** drawer to show `#input-lora-model` (`accounts/my-org/models/cwe-repair-lora`, `$0` idle GPU), or switch to **`sql-null-filter`** to show the CWE / Forge-cyber-1 Cyber Access advisory (noting Cyber Access Program sandbox approval).
4. Toggle the Workbench **`/v1` Gateway** tab between **`OpenAI /v1/chat/completions`** (`flashpoint/cegis-ultrafast` or `flashpoint/cegis-spot`) and **`Anthropic /v1/messages`**, click **Test `/v1` gateway**, and highlight `x-flashpoint-attestation-sha256` alongside `x-flashpoint-winner-model`, `x-flashpoint-serving-tier`, and `x-flashpoint-cegis-rounds`.

**Narration**:
> "You can drop in custom modules repaired by our offline AST synthesizer, run 50%-off Spot CI gates with automatic Ultra-fast preemption fallback and SHA-256 receipts (`flashpoint ci --tier spot --attest`), plug in a no-GPU Serverless LoRA or Cyber Access adapter on DeepSeek-V4.1-Flash, or point OpenAI and Anthropic SDKs at `/v1/chat/completions` and `/v1/messages`."

---

## `1:35–2:00` — 5-Incident Fleet Sweep, ROI Simulator & MCP / Nexus Export

**Visual**:
1. Open the **5-incident suite & ROI** tab, click **Run 5-incident suite** (`POST /api/benchmark`) to stream all 5 scenarios row-by-row, and scrub the **Verified repairs / day** slider (`25–2,500`) to show live monthly/annual spend and engineering hours saved.
2. Open the **Fireworks Nexus CLI** tab (or run `./bin/flashpoint.mjs nexus-config --harness mcp --mode nexus-auto`), showing `curl -fsSL https://nexus.fireworks.ai/install.sh | bash` and `claude mcp add flashpoint -- node ./bin/flashpoint.mjs mcp` (exposing `flashpoint_cegis_fix`, `flashpoint_verify_sandbox`, `flashpoint_mutate_fault`, and `flashpoint_nexus_route`).

**Narration**:
> "Run the full 5-incident fleet sweep and Team ROI simulator live in the workbench, install Fireworks Nexus, and attach Flashpoint's native 4-tool MCP server straight to Claude Code. Flashpoint: sub-2-second verified patches powered by Fireworks Ultra-fast and Nexus."

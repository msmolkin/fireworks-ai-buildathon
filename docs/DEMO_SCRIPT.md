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
1. Click **Race CEGIS patches** on `webhook-idempotency` (`Open-weight only` track).
2. Watch the live baseline TAP failure reproduce in `< 150 ms`.
3. Watch Round 1 stream 3 open-weight lanes in parallel (`deepseek-v4p1-flash-1017-ultrafast` Surgical, `kimi-k3p1-pro-ultrafast` Hardened, `glm-fast-latest` Adversarial Breaker) while the `45 tok/s` legacy bar crawls behind.
4. Highlight Lane A (`surgical`): it passes **100% of baseline tests**, **then gets caught** by the Breaker's adversarial gateway-error-plus-retry test because it leaked the `inflight` lock without a `finally` block!
5. Watch Round 2 trigger automatically: Flashpoint feeds the exact failing TAP counterexample back to `deepseek-v4p1-flash-1017-ultrafast`, repairs it with `try/finally`, re-verifies in the isolated Node TAP sandbox, and crowns the minimal 100%-green winner in `~1.05s` (`92.3%` cost saved vs 45 tok/s closed frontier).

**Narration**:
> "In Round 1, three Ultra-fast open-weight lanes race in parallel. Look at the Surgical lane—it passes every baseline unit test, which is where normal agents stop. But our GLM Adversarial Breaker synthesized a transient gateway failure followed by a retry, catching a poisoned lock leak! Flashpoint feeds that exact TAP counterexample straight into Round 2, adds the missing `finally` cleanup, re-runs the real Node TAP sandbox, and delivers a 100% verified minimal diff in about a second—saving over 92% in inference cost."

---

## `1:05–1:35` — Custom AST Synthesizer, CI SHA-256 Attestation & Dual-Protocol `/v1` Gateway

**Visual**:
1. Switch the scenario selector to **`Custom module & test`** (pre-populated `calculateTierDiscount` boundary bug failing `2/3` baseline assertions; you can also click **Inject live fault** on any passing module to preview a live mutation diff) and click **Race CEGIS patches**. The race clears any prior fault preview, runs the offline AST synthesizer (`src/sandbox/synthesizer.mjs`, up to 24 heuristic repairs) to turn the failing baseline into `5/5 green` (`3/3` baseline + `2/2` adversarial), and enables **Download receipt** (`flashpoint-attestation-*.json`, containing `servingTier`, `loraAdapter`, and `bundleSha256`).
2. In Terminal 2, run offline `fix` or Spot CI verification with a SHA-256 receipt (`--tier spot` for 50%-off Spot CI):
   ```bash
   ./bin/flashpoint.mjs ci webhook-idempotency --tier spot --attest /tmp/receipt.json
   ```
3. Toggle the **`Spot CI (50% off)`** switch in the route strip, open **`Fireworks key`** to show the Serverless LoRA input (`accounts/my-org/models/cwe-repair-lora`, `$0` idle GPU), or switch to **`sql-null-filter`** (resolved in 1 round via `IS NULL` + `1 = 0` + identifier quoting in `~0.63s`) to show the CWE / Forge-cyber-1 Cyber Access advisory (noting Cyber Access Program sandbox approval).
4. Open the **`Dual /v1 gateway`** tab, toggle between **`OpenAI /v1/chat/completions`** (`flashpoint/cegis-ultrafast` or `flashpoint/cegis-spot`) and **`Anthropic /v1/messages`**, click **Test /v1 gateway**, and highlight `x-flashpoint-attestation-sha256` alongside `x-flashpoint-winner-model`, `x-flashpoint-serving-tier`, and `x-flashpoint-cegis-rounds`.

**Narration**:
> "You can drop in custom modules repaired offline by our AST synthesizer (`flashpoint fix` or `Custom module & test`), run 50%-off Spot CI gates with automatic Ultra-fast preemption fallback and SHA-256 receipts (`flashpoint ci --tier spot --attest`), plug in a no-GPU Serverless LoRA or Cyber Access adapter on DeepSeek-V4.1-Flash, or point OpenAI and Anthropic SDKs at `/v1/chat/completions` and `/v1/messages`."

---

## `1:35–2:00` — 5-Incident Fleet Sweep, ROI Simulator & MCP / Nexus Export

**Visual**:
1. Open the **5-incident suite & ROI** tab, click **Run 5-incident suite** (`POST /api/benchmark`) to stream all 5 scenarios row-by-row (`15.4x` avg speedup, `92.3%` cost saved, `5/5` verified winners), and scrub the **Verified repairs / day** slider (`25–2,500`) to show live monthly/annual spend and engineering hours saved.
2. Open the **Fireworks Nexus CLI** tab and select **MCP server** (or run `./bin/flashpoint.mjs nexus-config --harness mcp --mode nexus-auto --tier spot`), showing `curl -fsSL https://nexus.fireworks.ai/install.sh | bash` and `claude mcp add flashpoint -- node ./bin/flashpoint.mjs mcp` (exposing `flashpoint_cegis_fix`, `flashpoint_verify_sandbox`, `flashpoint_mutate_fault`, and `flashpoint_nexus_route` with `servingTier` and `loraModel` support).

**Narration**:
> "Run the full 5-incident fleet sweep and Team ROI simulator live in the workbench, install Fireworks Nexus, and attach Flashpoint's native 4-tool MCP server straight to Claude Code. Flashpoint: sub-2-second verified patches powered by Fireworks Ultra-fast and Nexus."

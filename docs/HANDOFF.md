# Handoff: Decisions to Carry Into the Credentialed Dev Environment

> Read this first if you are an agent picking up Flashpoint on a machine with real Fireworks / GitHub / email access.
> Written 2026-12-16 (PT). Sources: the Flashpoint build thread and the "TechEquity AI Event Overview" research thread.

## 1. Decisions already made (do not re-litigate)

| # | Decision | Why |
|---|---|---|
| D1 | **Flashpoint is the Fireworks Ultra-fast Buildathon entry.** No older app gets submitted there. | Fireworks rules require a brand-new project started Dec 14+ with a public GitHub repo. Flashpoint started Dec 16. |
| D2 | **Target the Open-weight only category** (Indie track unless the user says Startup). | Same top prize as Open + Closed, usually less crowded, and it matches `nexus auto --providers fireworks` (zero closed-model spend). |
| D3 | **Flashpoint is not the Merry Shipmas entry.** Merry Shipmas (due Sat Dec 19, 11:59 PM PT) gets a separate project, ideally in the Linq SMS/iMessage cash track. | Merry Shipmas scores 20/100 on real outside users; a developer patching tool is a weak fit and Open Build pays only a symbolic prize. |
| D4 | **`recallledger.org` is NOT the user's site.** Ignore every earlier recommendation built on it. The user's own Recall Ledger repo still needs auditing. | User correction on Dec 16. |
| D5 | **Audit the user's private repos before choosing the Merry Shipmas build**: Recall Ledger, Audri, FlowSpeak Mobile, plus other unpublished apps. | User offered GitHub access. Audit commit start dates, stack, AI usage, and effort to get a password-free public web URL live. |
| D6 | **Billing must be capped at or near $0.** | User requirement. See section 5. |

## 2. Critical eligibility gaps for Fireworks (fix these first)

1. **No verified Nexus usage yet.** Everything through commit `8fd01cf` was written by Antigravity agents, not through a Fireworks Nexus-connected coding agent. Fireworks requires meaningful, verifiable Nexus usage plus a **redacted Nexus dashboard screenshot**. From here on, do the real development work **through Nexus** (`nexus claude`, `nexus codex`, `nexus opencode`, or Cursor via Nexus). In `docs/SUBMISSION.md`, state honestly that the scaffold was built Dec 16 with Antigravity agents and that Nexus-verified work starts on the date it actually starts.
2. **No public GitHub repo.** The code currently lives only on temporary `smolkin.org` git remotes (the access token expires **2026-12-17 18:14 UTC = 10:14 AM PT Dec 17**). Push the full history to a public GitHub repo before then.
3. **Live calls may silently be replay.** In [`src/nexus/client.mjs`](../src/nexus/client.mjs), any live API error (including `HTTP 403`) falls back to recorded replay and only records `fallbackReason`. The demo video must show genuinely live inference, so fix and surface this (see section 4).
4. **Demo script is missing two required elements.** [`docs/DEMO_SCRIPT.md`](DEMO_SCRIPT.md) has no explicit **real human speaker** requirement (AI voiceover = disqualification) and no line saying *"My favorite feature about Fireworks Nexus is…"* with a concrete example.

## 3. What to transfer, ask Grok Bot, or find in email

### Transfer from this environment
- [ ] Full git history of Flashpoint: `git clone https://www.smolkin.org/git/flashpoint.git` (or `gemini-scratch.git`). The token is in the user's `smolkin.org` paste and expires Dec 17, 10:14 AM PT. **Never commit it.**
- [ ] This file, plus `SPEC.md`, `AGENTS.md`, and `docs/*`. They live in the repo, so the clone covers them.

### Ask Grok Bot or search the user's email for
- [ ] **Fireworks Buildathon registration confirmation** (`ultra-fast-buildathon.fireworks.ai`). Confirm the email used; it must match the Nexus account email.
- [ ] **Nexus Pro offer**: the 7-day free Pro pass or the $40 credit for existing accounts, and whether a card was attached. If it was, cancel at `nexus.fireworks.ai/settings/billing` right away. Pro access lasts until the period ends.
- [ ] **`FIREWORKS_API_KEY` (`fw_...`)** from `nexus.fireworks.ai/settings/api-keys`. Also note whether a separate `app.fireworks.ai` Platform key or credits exist (needed for section 4.3).
- [ ] **Daily Ultra-fast booster challenge emails** (posted 17:00 UTC, due 23:00 UTC, Dec 15–19). Completing **one** turns on Ultra-fast (1,200+ tok/s) routing for `auto` the next day. Boosters earn no judging points, but they make the live demo match the pitch.
- [ ] **HackerSquad submission link/account** and the exact submission form fields.
- [ ] **Track choice** (Indie vs Startup) and any teammates (Indie allows solo or up to 5).
- [ ] **Desired public GitHub location** (`github.com/msmolkin/...` or `github.com/smolkapps/...`) and repo name.
- [ ] **Repo access for the D5 audit**: locations of Recall Ledger, Audri, and FlowSpeak Mobile (a read-only fine-grained PAT, or local clones).
- [ ] **Merry Shipmas account state** (`app.merryshipmas.com`): whether the user checked in at the Dec 12 SF hub (unlocks the SF Local prize), plus any Linq or Fetch.ai sponsor sign-up or credential emails.

## 4. Code changes to make (through the Nexus-connected agent, so they count)

1. **403 to `auto` fallback (highest priority).** Per the Nexus Open Models docs, **Nexus Pro keys reject explicit open-model IDs with `HTTP 403` and accept only `model: "auto"`**. Confirm this on the first live call. Then:
   - In `client.mjs` `streamLiveCompletion` callers (`streamPatchCandidate`, `streamCegisRepair`): on `HTTP 403` from a pinned router ID, retry once with `model: "auto"` and record `nexusAutoFallback: true`, mirroring the existing Spot `429`/`503` fallback path.
   - Add a test alongside `test/dec2026-releases.test.mjs`, mocking a 403 followed by a 200 on `auto`.
2. **Make replay fallback loud during live runs.** When a key is present but a lane fell back to replay, show it in the UI (lane row plus `#execution-mode-label`), the CLI summary, and a `x-flashpoint-execution-mode: replay-fallback` header. A "live" demo must never quietly be replay.
3. **Spot routers and Serverless LoRA need a Platform key.** The Wave 4 `*-us-spot` router IDs and `accounts/{acct}/models/{lora}` IDs are explicit model IDs, so a Nexus Pro key will 403 on them. Either gate the `Spot CI (50% off)` toggle and LoRA input behind a detected `app.fireworks.ai` Platform key, or label them clearly as requiring one. Keep the Nexus Pro happy path on `model: "auto"`.
4. **Docs for submission.**
   - `docs/DEMO_SCRIPT.md`: add "real human voice only, no AI voiceover" and the line *"My favorite feature about Fireworks Nexus is…"* with a concrete Flashpoint example (for instance, Nexus Auto routing a 95/100-complexity incident).
   - `docs/SUBMISSION.md`: add the public GitHub URL, a placeholder for the redacted Nexus dashboard screenshot, the honest build-history disclosure from section 2.1, and the category: **Open-weight only**.
5. **Run real Fireworks inference for the demo.** Put the key in `.env` (`FIREWORKS_API_KEY=`). Leave `ANTHROPIC_API_KEY` and `OPENAI_API_KEY` blank. Re-run `npm run bench -- --write-doc` live and commit the refreshed `docs/BENCHMARKS.md` with live (not replay) numbers.

## 5. Billing guardrails (D6)

- **Nexus Pro has no overages.** When included usage runs out, turns pause until the window resets. If a card was attached for the free week, cancel the plan right away.
- **Lock out closed models:** after `nexus login`, run `nexus auto --providers fireworks`. Never add Anthropic/OpenAI provider keys in Nexus or in Flashpoint's `.env`. This also keeps the entry in the Open-weight only category.
- **Platform key (`app.fireworks.ai`), if used:** prepaid credits only. Keep **Auto Reload OFF** and optionally set a monthly spend limit of $2–$5. When credits run out, calls fail with `HTTP 402` instead of billing.
- **Expected spend:** `npm test` and CI make zero live calls (replay and offline AST). One live 2-round race is about 3,000 tokens, under $0.003.

## 6. Setup sequence on the credentialed machine

```bash
curl -fsSL https://nexus.fireworks.ai/install.sh | bash   # use the same email as the Buildathon registration
nexus login
nexus auto --providers fireworks                          # Fireworks-hosted models only
git clone <smolkin flashpoint remote> flashpoint && cd flashpoint
git remote add github git@github.com:<owner>/<repo>.git && git push github main   # public repo
cp .env.example .env   # set FIREWORKS_API_KEY only
nexus claude           # or nexus codex / nexus opencode, then do section 4 work through it
npm test && npm start  # http://localhost:4310
```

Git identity: `SmolkAI <ai@smolkapps.com>` (see `AGENTS.md`). Commit early and often.

## 7. Deadlines

| Event | Deadline | Gate |
|---|---|---|
| smolkin.org git token | **Thu Dec 17, 10:14 AM PT** | Move history to public GitHub before this |
| Fireworks daily boosters | Dec 15–19, 23:00 UTC each day | Optional; one completion enables Ultra-fast routing |
| Merry Shipmas | **Sat Dec 19, 11:59 PM PT** | 2/2/1 gate: live public URL, test 2 peers, receive 2 notes, ship 1 update |
| Fireworks Ultra-fast Buildathon | **Sun Dec 20, 11:59 PM PST** | Public GitHub, Nexus dashboard screenshot, human-voiced HackerSquad video |

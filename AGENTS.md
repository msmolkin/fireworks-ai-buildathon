# Agent Instructions (`AGENTS.md`)

> **Start here:** read [`docs/HANDOFF.md`](docs/HANDOFF.md) before doing anything. It lists the locked decisions, the Fireworks eligibility gaps (Nexus-verified work, public GitHub, 403 to `auto` fallback, demo-video rules), what to fetch from the user's email or Grok Bot, and the billing guardrails.

## 1. Git Author & Committer Identity

- **Set identity before committing**: Use `SmolkAI <ai@smolkapps.com>` (other approved emails: `ai@michaelcli.com`, `swarm@smolkapps.com`, `swarm@michaelcli.com`) instead of `Flashpoint Swarm <swarm@flashpoint.dev>`. Verify `git config user.name` and `git config user.email` before committing.
- **Rewriting past history is optional**: Earlier commits in this repository used the placeholder `Flashpoint Swarm <swarm@flashpoint.dev>`. Rewriting those historical commits (e.g., via `git filter-repo --mailmap` or `git filter-branch --env-filter`) is **optional and not required**.
- **Avoid `flashpoint.dev`**: Do not use `flashpoint.dev` as a project domain or email domain in new commits or documentation (it is not owned by this project).
- Also verify `git grep -i "smk_git"` returns zero matches so no temporary remote tokens are ever committed.

## 2. Runtime & Verification Conventions

- **Node.js**: Requires Node `>= 22.0.0` (tested on `v26.15.0`), pure ESM with zero external runtime dependencies. In non-interactive shells, ensure Node is on `PATH`:
  ```bash
  export PATH="/Users/demouser/.nvm/versions/node/v26.15.0/bin:$HOME/.local/bin:$PATH"
  ```
- **Checks**:
  - `npm test` — runs all unit, TAP sandbox, MCP, CLI, and HTTP/SSE E2E tests.
  - `npm start` — launches the Flashpoint Workbench and `/v1` verification gateways on port `4310`.
  - `npm run bench -- --write-doc` — runs the 5-scenario CEGIS benchmark suite.

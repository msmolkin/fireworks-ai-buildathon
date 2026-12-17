# Agent Instructions (`AGENTS.md`)

## 1. Git Author & Committer Identity

- **Set identity before committing**: Use `SmolkAI <ai@smolkapps.com>` (other approved emails: `ai@michaelcli.com`, `swarm@smolkapps.com`, `swarm@michaelcli.com`). Verify `git config user.name` and `git config user.email` before committing.
- Never commit `FIREWORKS_API_KEY`, provider API keys, or temporary auth tokens.

## 2. Runtime & Verification Conventions

- **Node.js**: Requires Node `>= 22.0.0`, pure ESM with zero external runtime dependencies.
- **Checks**:
  - `npm test` — runs all unit, TAP sandbox, MCP, CLI, and HTTP/SSE E2E tests.
  - `npm start` — launches the Flashpoint Workbench and `/v1` verification gateways on port `4310`.
  - `npm run bench -- --write-doc` — runs the 5-scenario CEGIS benchmark suite.

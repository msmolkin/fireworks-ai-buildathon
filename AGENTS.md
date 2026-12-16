# Agent Instructions (`AGENTS.md`)

## 1. Git Author & Committer Identity Requirement (Action Required Before Submission)

- **Existing commits must have their git committers/authors modified**: All commits currently in this repository were created under the placeholder identity `Flashpoint Swarm <swarm@flashpoint.dev>`.
- Before mirroring to a public GitHub repository or submitting to the Fireworks Ultrafast Buildathon, **rewrite the git history to replace all author and committer names and email addresses** (`GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME`, `GIT_COMMITTER_EMAIL`) with the real builder/team member identity (for example, using `git filter-repo --mailmap` or `git filter-branch --env-filter`), and update local `git config user.name` and `git config user.email` for any subsequent commits.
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

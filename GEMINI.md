# Gemini Agent Instructions (`GEMINI.md`)

See [AGENTS.md](./AGENTS.md) for full repository instructions.

## Git Author & Committer Identity Requirement (Action Required Before Submission)

- **Git committers/authors must be modified**: All commits currently in this repository use the placeholder identity `Flashpoint Swarm <swarm@flashpoint.dev>`.
- Before publishing to a public GitHub repository or submitting to the Fireworks Ultrafast Buildathon, **rewrite the git history to modify all author and committer names and emails** (`GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME`, `GIT_COMMITTER_EMAIL`) to the real team member(s)' git identity, and set `git config user.name` / `git config user.email` before making new commits.
- Never commit `FIREWORKS_API_KEY`, provider keys, or temporary `smk_git_` remote tokens.

## Runtime & Verification

- Node.js `>= 22.0.0` (pure ESM, zero external dependencies).
- Run `npm test` after edits and `npm start` to serve the workbench and `/v1` gateways on port `4310`.

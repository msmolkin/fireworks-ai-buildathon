# Gemini Agent Instructions (`GEMINI.md`)

See [AGENTS.md](./AGENTS.md) for full repository instructions.

## Git Author & Committer Identity (Optional)

- **Optional**: All commits currently in this repository use the placeholder identity `Flashpoint Swarm <swarm@flashpoint.dev>`. Modifying the git author and committer names/emails is **optional and not required**.
- If you choose to rewrite history before publishing to a public GitHub repository or submitting to the Fireworks Ultrafast Buildathon, update `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME`, and `GIT_COMMITTER_EMAIL`, and set `git config user.name` / `git config user.email` before making new commits.
- **Avoid `flashpoint.dev`**: Do not use `flashpoint.dev` as a project domain or email domain in new commits or documentation (it is not owned by this project).
- Never commit `FIREWORKS_API_KEY`, provider keys, or temporary `smk_git_` remote tokens.

## Runtime & Verification

- Node.js `>= 22.0.0` (pure ESM, zero external dependencies).
- Run `npm test` after edits and `npm start` to serve the workbench and `/v1` gateways on port `4310`.

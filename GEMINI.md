# Gemini Agent Instructions (`GEMINI.md`)

See [AGENTS.md](./AGENTS.md) for full repository instructions.

## Git Author & Committer Identity

- **Set identity before committing**: Use `SmolkAI <ai@smolkapps.com>` (other approved emails: `ai@michaelcli.com`, `swarm@smolkapps.com`, `swarm@michaelcli.com`) instead of `Flashpoint Swarm <swarm@flashpoint.dev>`. Check `git config user.name` and `git config user.email` before committing.
- **Rewriting past history is optional**: Earlier commits used `Flashpoint Swarm <swarm@flashpoint.dev>`; rewriting historical commits is **optional and not required**.
- **Avoid `flashpoint.dev`**: Do not use `flashpoint.dev` as a project domain or email domain in new commits or documentation (it is not owned by this project).
- Never commit `FIREWORKS_API_KEY`, provider keys, or temporary `smk_git_` remote tokens.

## Runtime & Verification

- Node.js `>= 22.0.0` (pure ESM, zero external dependencies).
- Run `npm test` after edits and `npm start` to serve the workbench and `/v1` gateways on port `4310`.

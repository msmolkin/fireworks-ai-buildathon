# Gemini Agent Instructions (`GEMINI.md`)

See [AGENTS.md](./AGENTS.md) for full repository instructions.

## Git Author & Committer Identity

- **Set identity before committing**: Use `SmolkAI <ai@smolkapps.com>` (other approved emails: `ai@michaelcli.com`, `swarm@smolkapps.com`, `swarm@michaelcli.com`). Check `git config user.name` and `git config user.email` before committing.
- Never commit `FIREWORKS_API_KEY`, provider keys, or temporary tokens.

## Runtime & Verification

- Node.js `>= 22.0.0` (pure ESM, zero external dependencies).
- Run `npm test` after edits and `npm start` to serve the workbench and `/v1` gateways on port `4310`.

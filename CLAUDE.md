# Bladerift

1v1 browser fighting game; npm workspaces `shared` (deterministic sim), `client` (Phaser 4 PWA), `server`.
`npm run check` is the gate (rules, tsc, vitest, parry/press/fuzz sims, duelsim 40-60% balance); CI runs it.
UI changes also need `node tools/touchcheck.mjs --url=<dev>` and `node tools/viewportcheck.mjs --url=<dev>`.

- `packages/shared/src` must give identical results on server and client; gameplay state lives in `FighterState` + `STATE_KEYS`.
- Changing the wire format or predicted sim rules bumps `PROTOCOL_VERSION`, and the online server is redeployed with the client.
- Hero art: `art/characters/<id>/character.json` -> `tools/sprites/gen.mjs` -> `python tools/sprites/process.py <id>`; frames picked in `spriteAnim.ts`.
- Designs stay original: legendary/historical names and archetypes, no copied franchise designs or ability names.
- Assets: CC0, CC BY, MIT, OFL only, credited in `docs/LICENSES.md`.
- Deploy: `bash deploy/deploy-hostinger.sh` (maintainer SSH alias; `--rollback` restores).

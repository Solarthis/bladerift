#!/usr/bin/env node
// Codebase rules that grep can enforce. Run by `npm run check` and CI.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });
const grep = (re, ...paths) => {
  try { return git('grep', '-InE', '-e', re, '--', ...paths).trim().split('\n').filter(Boolean); }
  catch (e) { if (e.status === 1) return []; throw e; }
};
const problems = [];

// Weapons are read through weaponAt(load, slot): slots 2/3 are the stance weapon, not load.weapons.
// Literal [0]/[1] (the two kit slots, e.g. the wire encoder) are fine; a variable slot is not.
for (const hit of grep('load\\.weapons\\[[^]01]', 'packages', 'tools'))
  if (/^packages\/[^/]+\/src\//.test(hit) && !hit.startsWith('packages/shared/src/heroes.ts:')) problems.push(`${hit}\n    use weaponAt(load, slot)`);

// Only public, non-secret env values may be tracked.
for (const f of git('ls-files').split('\n').filter((f) => /(^|\/)\.env(\.|$)/.test(f))) {
  if (f !== 'packages/client/.env.production') { problems.push(`${f}: env file tracked`); continue; }
  for (const line of readFileSync(f, 'utf8').split('\n'))
    if (line.trim() && !line.startsWith('#') && !/^VITE_ONLINE_URL=https:\/\//.test(line)) problems.push(`${f}: only VITE_ONLINE_URL may be set (${line.split('=')[0]})`);
}

// No keys or tokens anywhere in tracked text.
for (const hit of grep('-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_|sk-[A-Za-z0-9]{20,}', '.', ':!tools/check-rules.mjs'))
  problems.push(`${hit.slice(0, 120)}\n    credential-shaped string`);

if (problems.length) {
  console.error(`check-rules failed:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log('check-rules: ok');

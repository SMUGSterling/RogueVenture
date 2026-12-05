// Bundles the headless simulator with esbuild (ships with Vite) and runs it under Node.
// Usage: npm run sim [-- --runs=500 --workers=4 --out=BALANCE_REPORT.md --check]   |   npm run stress
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outfile = resolve(root, '.sim-build/cli.mjs');
await build({ entryPoints: [resolve(root, 'src/sim/cli.ts')], bundle: true, platform: 'node', format: 'esm', target: 'node20', outfile, logLevel: 'warning' });
const r = spawnSync(process.execPath, [outfile, ...process.argv.slice(2)], { stdio: 'inherit', cwd: root });
process.exit(r.status ?? 1);

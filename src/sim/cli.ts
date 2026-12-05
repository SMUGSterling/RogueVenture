import { fork } from 'node:child_process';
import { cpus } from 'node:os';
import { writeFileSync } from 'node:fs';
import { simulateRun, type SimResult } from './runner';
import { aggregate, renderReport, targets } from './report';
import { stressWorld } from './stress';
import { simulateCampaign, aggregateCampaigns, type CampaignResult } from './campaign';
import { defaultSave, upgradedSave } from '../engine/meta';
import { WEAPON_IDS } from '../data/weapons';

const arg = (k: string, d: string) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const saveFor = (profile: string) => (profile === 'fresh' ? defaultSave() : upgradedSave(0.5));
/** run i -> (seed, weapon). Both profiles share seeds so they face identical dungeons. */
const plan = (i: number) => ({ seed: 1000 + i * 7919, weapon: WEAPON_IDS[i % WEAPON_IDS.length] });

if (process.env.SIM_JOB) {
  const job = JSON.parse(process.env.SIM_JOB) as { profile: string; runs: number; k: number; of: number };
  if (job.profile === 'campaign') {
    const cs: CampaignResult[] = [];
    for (let i = job.k; i < job.runs; i += job.of) cs.push(simulateCampaign(5000 + i * 131));
    process.send!(cs, () => process.exit(0));
  } else {
  const out: SimResult[] = [];
  const save = saveFor(job.profile);
  for (let i = job.k; i < job.runs; i += job.of) {
    const { seed, weapon } = plan(i);
    const r = simulateRun(seed, weapon, save);
    if (r.crashed) r.crashed = r.crashed.slice(0, 1500);
    out.push(r);
  }
  process.send!(out, () => process.exit(0));
  }
} else if (flag('trace')) {
  // single-run diagnostic: npm run sim -- --trace --seed=1000 --weapon=rifle [--profile=fresh]
  const r = simulateRun(parseInt(arg('seed', '1000'), 10), arg('weapon', 'rifle'), saveFor(arg('profile', 'fresh')), true);
  console.log(JSON.stringify({ ...r, crashed: r.crashed }, null, 1));
} else if (flag('stress')) {
  console.log('Entity stress test (wall-clock per 60Hz tick; frame budget 16.6ms, engine budget 4ms)\n');
  console.log('projectiles  enemies   avg ms   p95 ms   max ms');
  for (const [p, e] of [[250, 25], [500, 50], [1000, 100], [1500, 150]]) {
    const r = stressWorld(p, e, 600);
    console.log(`${String(p).padStart(11)}  ${String(e).padStart(7)}  ${r.avgMs.toFixed(3).padStart(7)}  ${r.p95Ms.toFixed(3).padStart(7)}  ${r.maxMs.toFixed(3).padStart(7)}`);
  }
} else {
  const runs = parseInt(arg('runs', '1000'), 10);
  const workers = Math.max(1, Math.min(parseInt(arg('workers', String(cpus().length)), 10), runs));
  const t0 = Date.now();
  const campaigns = parseInt(arg('campaigns', '24'), 10);
  const runProfile = <T = SimResult>(profile: string, n = runs, w = workers) => Promise.all(Array.from({ length: Math.max(1, Math.min(w, n)) }, (_, k) => new Promise<T[]>((res, rej) => {
    const c = fork(process.argv[1], [], { env: { ...process.env, SIM_JOB: JSON.stringify({ profile, runs: n, k, of: Math.max(1, Math.min(w, n)) }) } });
    let got: T[] | null = null;
    c.on('message', m => { got = m as T[]; });
    c.on('exit', code => (got ? res(got) : rej(new Error(`sim worker ${k} exited with code ${code} and no result`))));
  }))).then(x => x.flat());
  const [fr, ur] = await Promise.all([runProfile('fresh'), runProfile('upgraded')]);
  for (const [n, rs] of [['fresh', fr], ['upgraded', ur]] as const) for (const r of rs) if (r.stalled || r.crashed) console.log(`${r.crashed ? 'CRASH' : 'STALL'}: --trace --seed=${r.seed} --weapon=${r.weapon} --profile=${n}`);
  const fresh = aggregate('Fresh saves (0 meta-upgrades)', fr), up = aggregate('Upgraded saves (50% meta-upgrades)', ur);
  const camp = campaigns > 0 ? aggregateCampaigns(await runProfile<CampaignResult>('campaign', campaigns)) : null;
  const secs = (Date.now() - t0) / 1000;
  const out = arg('out', 'BALANCE_REPORT.md');
  writeFileSync(out, renderReport(fresh, up, { seconds: secs, workers }, camp));
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  for (const p of [fresh, up]) {
    console.log(`\n${p.name}: win ${pct(p.winRate)} · avg biome ${p.avgBiome.toFixed(2)} · rooms ${p.avgRooms.toFixed(1)} · ${(p.avgSeconds / 60).toFixed(1)}min · crashes ${p.crashes} · stalls ${p.stalls}`);
    console.log('  bosses: ' + p.bossKill.map(b => `${b.id} ${pct(b.ofAttempts)} of ${b.attempts}`).join(' | '));
    console.log('  weapons: ' + p.weapons.map(w => `${w.id} ${pct(w.winRate)} (b${w.avgBiome.toFixed(2)}, r${w.avgRooms.toFixed(1)})`).join(' | '));
    console.log('  hurt by: ' + p.dmgSources.slice(0, 10).map(d => `${d.id} ${pct(d.share)}`).join(' | '));
    if (p.firstCrash) console.log('  first crash: ' + p.firstCrash.split('\n').slice(0, 4).join('\n    '));
  }
  if (camp) {
    console.log(`\nCampaign (${camp.n} saves): ${camp.beaten} beaten · runs ${camp.runs.p10}/${camp.runs.median}/${camp.runs.p90} · hours ${camp.hours.p10.toFixed(1)}/${camp.hours.median.toFixed(1)}/${camp.hours.p90.toFixed(1)} · avg run ${camp.avgRunMinutes.toFixed(1)}min · win ${pct(camp.winRate)} · crashes ${camp.crashes} · stalls ${camp.stalls}`);
    console.log('  milestones: ' + camp.milestones.map(m => `${m.label} run ${m.run} @${m.hours.toFixed(1)}h (${m.reached})`).join(' | '));
  }
  console.log(`\nTargets (${((Date.now() - t0) / 1000).toFixed(0)}s, ${workers} workers):`);
  const T = targets(fresh, up, camp);
  for (const t of T) console.log(`  [${t.pass ? 'PASS' : 'FAIL'}] ${t.label}: ${t.value}`);
  console.log(`\nWrote ${out}`);
  if (flag('check') && T.some(t => !t.pass)) process.exit(1);
}

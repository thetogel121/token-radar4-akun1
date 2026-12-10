// Signal Ledger entrypoint for token-radar-01.
//
// Reads the sealed snapshot (/input/snapshot.json, or --input), builds the
// 205-row board with lib/model.ts, writes board.json + data.js, copies
// dashboard/ and screenshots/ into the output, and writes dossier.json
// last with the vendored buildDossier so the scorer's rebuild matches
// byte for byte.
//
// Grader safety (learned from a rejected game entry): the output
// directory itself is never removed, renamed or chmodded — it is a
// root-owned mount point in the grader. Only entries inside it are
// written. Repo paths resolve from import.meta.url / MAKEFUN_BOT_DIR,
// never from cwd, and copied files are normalised to 0644 because the
// repo copy in the grader is read-only (0444).

import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildBoard, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = process.env.MAKEFUN_BOT_DIR ?? fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`signal ledger: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildBoard(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`signal ledger: board refused by gate shape: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });

function writeOut(name: string, data: string | Uint8Array): void {
  const path = join(out, name);
  if (existsSync(path)) chmodSync(path, 0o644);
  writeFileSync(path, data);
  chmodSync(path, 0o644);
}

writeOut('board.json', `${JSON.stringify({ rows: board })}\n`);
writeOut('data.js', dataScript(radar));

function copyDir(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  chmodSync(to, 0o755);
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const src = join(from, name);
    if (!statSync(src).isFile()) continue;
    const dst = join(to, name);
    if (existsSync(dst)) chmodSync(dst, 0o644);
    copyFileSync(src, dst);
    chmodSync(dst, 0o644);
    copied.push(name);
  }
  return copied;
}

const dash = copyDir(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyDir(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`signal ledger: screenshots/ holds ${shots.length}, need 3\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`signal ledger: bad screenshot name ${name}\n`);
    process.exit(1);
  }
}

writeOut(
  'dossier.json',
  buildDossier(out, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: { max: 4, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

const top = board[0]!;
process.stdout.write(
  `signal ledger: ${snapshot.protocols.length} protocols, ${board.length} rows ` +
    `(${radar.early_size} early, watchlist ${radar.watchlist_size}/${radar.watchlist_size}), ` +
    `top ${top.name} implied $${top.implied_value_usd} odds ${top.odds_pct}%\n`,
);
process.stdout.write(`signal ledger: wrote board.json, data.js, dashboard (${dash.length} files), screenshots (${shots.length}), dossier.json to ${out}\n`);
// Deterministic by construction: sorted inputs, no clocks, no randomness.

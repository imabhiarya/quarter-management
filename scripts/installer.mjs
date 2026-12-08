// Builds release/AWAS-Setup-<version>.exe with Inno Setup: the staged app (npm run package),
// a bundled Node.js 24 runtime, the AWAS window (Electron, AWAS.exe) and the AWAS.vbs server helper. Run with: npm run installer
import { copyFileSync, cpSync, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const root = join(import.meta.dirname, '..');
const stage = join(root, 'release', 'AWAS');
const runtime = join(root, 'installer', 'runtime');
const nodeExe = join(runtime, 'node.exe');
const win = process.env.SystemRoot ?? 'C:/Windows';
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

if (!existsSync(join(stage, 'server', 'index.ts'))) throw new Error('Run "npm run package" first.');

/** Node.js 24 (latest patch) for Windows x64, checked against nodejs.org's SHA-256 list. Cached in installer/runtime. */
async function fetchNode() {
  const base = 'https://nodejs.org/dist/latest-v24.x/';
  const sums = await (await fetch(base + 'SHASUMS256.txt')).text();
  const line = sums.split('\n').find((l) => l.trim().endsWith('-win-x64.zip'));
  if (!line) throw new Error('Could not find the Node.js 24 Windows download.');
  const [sha, file] = line.trim().split(/\s+/);
  console.log(`Downloading ${file}…`);
  mkdirSync(runtime, { recursive: true });
  const zip = join(runtime, file);
  const res = await fetch(base + file);
  if (!res.ok) throw new Error(`Download failed: ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(zip));
  const got = createHash('sha256').update(readFileSync(zip)).digest('hex');
  if (got !== sha) throw new Error('The Node.js download is damaged (checksum mismatch).');
  const folder = file.replace(/\.zip$/, '');
  execFileSync(join(win, 'System32', 'tar.exe'), ['-x', '-f', file, `${folder}/node.exe`], { cwd: runtime });
  copyFileSync(join(runtime, folder, 'node.exe'), nodeExe);
  rmSync(join(runtime, folder), { recursive: true, force: true });
  rmSync(zip, { force: true });
}

if (!existsSync(nodeExe)) await fetchNode();
mkdirSync(join(stage, 'node'), { recursive: true });
copyFileSync(nodeExe, join(stage, 'node', 'node.exe'));
console.log('Bundled Node.js', execFileSync(nodeExe, ['-v']).toString().trim());

// The AWAS window: Electron (desktop/main.cjs) as AWAS.exe, put next to server\, dist\ and node\.
console.log('Packaging the AWAS window (Electron)…');
const { packager } = await import('@electron/packager');
const electronOut = join(root, 'release', 'electron');
rmSync(electronOut, { recursive: true, force: true });
const [built] = await packager({
  dir: join(root, 'desktop'),
  out: electronOut,
  name: 'AWAS',
  executableName: 'AWAS',
  platform: 'win32',
  arch: 'x64',
  icon: join(root, 'awas.ico'),
  appVersion: pkg.version,
  asar: true,
  overwrite: true,
  win32metadata: { CompanyName: 'CWE Shillong', FileDescription: 'AWAS', ProductName: 'AWAS' },
});
cpSync(built, stage, { recursive: true });
rmSync(electronOut, { recursive: true, force: true });

// wscript wants Windows line endings.
const vbs = join(root, 'installer', 'AWAS.vbs');
writeFileSync(vbs, readFileSync(vbs, 'utf8').replace(/\r?\n/g, '\r\n'));

const iscc = [
  process.env.ISCC,
  join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Inno Setup 7', 'ISCC.exe'),
  join(process.env['ProgramFiles(x86)'] ?? '', 'Inno Setup 7', 'ISCC.exe'),
  join(process.env.ProgramFiles ?? '', 'Inno Setup 7', 'ISCC.exe'),
  join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Inno Setup 6', 'ISCC.exe'),
  join(process.env['ProgramFiles(x86)'] ?? '', 'Inno Setup 6', 'ISCC.exe'),
].find((p) => p && existsSync(p));
if (!iscc) throw new Error('Inno Setup is not installed (https://jrsoftware.org/isinfo.php), or set ISCC to ISCC.exe.');

execFileSync(iscc, [`/DAppVersion=${pkg.version}`, join(root, 'installer', 'AWAS.iss')], { stdio: 'inherit' });
console.log(`\nInstaller ready: ${join(root, 'release', `AWAS-Setup-${pkg.version}.exe`)}`);

// Makes release/AWAS-Install-<date>.zip: the built app plus only what the server needs to run,
// so a computer with just Node.js can run AWAS without internet. Run with: npm run package
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';

const root = join(import.meta.dirname, '..');
const out = join(root, 'release');
const stage = join(out, 'AWAS');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

if (!existsSync(join(root, 'dist', 'index.html'))) throw new Error('Run "npm run build" first.');
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

const copy = (p) => cpSync(join(root, p), join(stage, p), { recursive: true });
['server', 'dist', 'Start-AWAS.bat', 'Create-Desktop-Shortcut.bat', 'awas.ico', 'README.md'].forEach(copy);
// The server shares these rule files with the front end.
['entitlement.ts', 'priority.ts', 'notifyTemplates.ts', 'grounds.ts'].forEach((f) => copy(join('src', 'lib', f)));

// Every package that server/ imports. Keep in step with server/ (a missing one stops AWAS starting).
const RUNTIME = ['hono', '@hono/node-server', 'unpdf', 'read-excel-file', 'tesseract.js', '@tesseract.js-data/eng'];
writeFileSync(
  join(stage, 'package.json'),
  JSON.stringify(
    {
      name: pkg.name,
      version: pkg.version,
      description: pkg.description,
      private: true,
      type: 'module',
      engines: pkg.engines,
      scripts: { start: 'node --disable-warning=ExperimentalWarning server/index.ts' },
      dependencies: Object.fromEntries(RUNTIME.map((d) => [d, pkg.dependencies[d]])),
    },
    null,
    2,
  ),
);
console.log('Installing runtime packages…');
execSync('npm install --omit=dev --no-audit --no-fund', { cwd: stage, stdio: 'inherit' });

// Stop here if the staged server imports a file or package that was not copied: AWAS would not start.
const missing = [];
for (const dir of ['server', join('src', 'lib')]) {
  for (const f of readdirSync(join(stage, dir)).filter((n) => n.endsWith('.ts'))) {
    const code = readFileSync(join(stage, dir, f), 'utf8');
    // `... from 'x';` ending a line, or `import('x')`.
    for (const [, a, b] of code.matchAll(/\bfrom\s+['"]([^'"]+)['"];?[ \t]*$|\bimport\(\s*['"]([^'"]+)['"]\s*\)/gm)) {
      const spec = a ?? b;
      if (spec.startsWith('node:')) continue;
      if (spec.startsWith('.')) {
        if (!existsSync(join(stage, dir, spec))) missing.push(`${join(dir, f)} -> ${spec}`);
      } else {
        const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
        if (!existsSync(join(stage, 'node_modules', name))) missing.push(`${join(dir, f)} -> ${spec}`);
      }
    }
  }
}
if (missing.length) {
  throw new Error(`The package is missing what the server needs (add to the copy list or RUNTIME):\n  ${[...new Set(missing)].join('\n  ')}`);
}

const d = new Date();
const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const zip = join(out, `AWAS-Install-${stamp}.zip`);
rmSync(zip, { force: true });
// Windows' own tar writes ZIP files (a Git Bash tar earlier in PATH cannot).
const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'tar.exe') : 'tar';
execSync(`"${tar}" -a -c -f "AWAS-Install-${stamp}.zip" AWAS`, { cwd: out, stdio: 'inherit' });
console.log(`\nInstall package ready: ${zip}`);

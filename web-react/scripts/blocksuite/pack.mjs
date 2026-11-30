// Pack AFFiNE-monorepo BlockSuite packages (built with tsc --build) into npm tarballs.
// Rewrites exports ./src/X.ts -> { types: ./dist/X.d.ts, import: ./dist/X.js } and
// workspace:* deps -> exact version. Usage: node bs-pack.mjs <blocksuiteDir> <outDir>
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, cpSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';

const [root, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

function findPkgs(dir, acc = []) {
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules' || e === 'dist' || e === 'src') continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) findPkgs(p, acc);
    else if (e === 'package.json') acc.push(dir);
  }
  return acc;
}

const toDist = (v) => {
  if (typeof v !== 'string' || !v.startsWith('./src/')) return v;
  const base = v.replace(/^\.\/src\//, './dist/').replace(/\.tsx?$/, '');
  return v.endsWith('.ts') || v.endsWith('.tsx') ? { types: `${base}.d.ts`, import: `${base}.js` } : v;
};

// tsc (moduleResolution: bundler) leaves extensionless relative imports; Node ESM needs
// explicit files. Rewrite './x' -> './x.js' or './x/index.js' based on what exists.
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
const NM = join(root, '..', 'node_modules');
function fixImports(dir) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) { fixImports(p); continue; }
    if (!p.endsWith('.js')) continue;
    const src = readFileSync(p, 'utf8');
    const out = src.replace(/((?:from|import)\s*\(?\s*['"])([^'"]+)(['"])/g, (m, a, spec, b) => {
      if (/\.(js|mjs|cjs|json|css|wasm)$/.test(spec)) return m;
      let abs;
      if (spec.startsWith('.')) abs = join(dirname(p), spec);
      else {
        // Deep import into a package with no exports map (e.g. lodash-es/isEqual).
        const mm = spec.match(/^((?:@[^/]+\/)?[^/@][^/]*)\/(.+)$/);
        if (!mm) return m;
        const pkgDir = join(NM, mm[1]);
        if (!existsSync(join(pkgDir, 'package.json'))) return m;
        if (JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')).exports) return m;
        abs = join(pkgDir, mm[2]);
      }
      if (existsSync(abs + '.js')) return a + spec + '.js' + b;
      if (existsSync(join(abs, 'index.js'))) return a + spec + '/index.js' + b;
      // Sub-directory with its own package.json (e.g. @atlaskit/.../element/adapter).
      if (existsSync(join(abs, 'package.json'))) {
        const sub = JSON.parse(readFileSync(join(abs, 'package.json'), 'utf8'));
        const entry = sub.module || sub.main;
        if (entry) return a + join(spec, entry) + b;
      }
      return m;
    });
    const noMap = out.replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '\n');
    if (noMap !== src) writeFileSync(p, noMap);
  }
}

const map = {};
for (const dir of findPkgs(root)) {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  if (pkg.private || !pkg.name?.startsWith('@blocksuite/')) continue;
  const stage = join(out, '_stage', pkg.name.replace('/', '__'));
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  // No .map files: they point at src/, which is not shipped.
  cpSync(join(dir, 'dist'), join(stage, 'dist'), { recursive: true, filter: (s) => !s.includes('__tests__') && !s.endsWith('.map') });
  fixImports(join(stage, 'dist'));
  if (pkg.exports) pkg.exports = Object.fromEntries(Object.entries(pkg.exports).map(([k, v]) => [k, toDist(v)]));
  for (const f of ['dependencies', 'peerDependencies', 'optionalDependencies'])
    for (const [k, v] of Object.entries(pkg[f] ?? {})) if (String(v).startsWith('workspace')) pkg[f][k] = pkg.version;
  delete pkg.devDependencies;
  delete pkg.scripts;
  pkg.files = ['dist'];
  writeFileSync(join(stage, 'package.json'), JSON.stringify(pkg, null, 2));
  const tgz = execFileSync('npm', ['pack', '--silent', '--pack-destination', out], { cwd: stage }).toString().trim().split('\n').pop();
  map[pkg.name] = tgz;
}
rmSync(join(out, '_stage'), { recursive: true, force: true });
writeFileSync(join(out, 'map.json'), JSON.stringify(map, null, 2));
console.log(`packed ${Object.keys(map).length} packages into ${relative(process.cwd(), out) || out}`);

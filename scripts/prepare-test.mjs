// Makes the bare 'three' / 'three-mesh-bvh' / 'three-bvh-csg' specifiers resolvable from
// Node by copying the vendored browser builds into gitignored node_modules packages.
// Idempotent — safe to run on every `npm test`.
import { cpSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vendor = join(root, 'vendor');
const mods = join(root, 'node_modules');

const pkgs = [
  { name: 'three', dir: 'three', version: '0.187.0', files: ['three.core.js', 'three.module.js'], main: 'three.module.js' },
  { name: 'three-mesh-bvh', dir: 'three-mesh-bvh', version: '0.10.0', files: ['three-mesh-bvh.module.js'], main: 'index.js' },
  { name: 'three-bvh-csg', dir: 'three-bvh-csg', version: '0.0.19', files: ['three-bvh-csg.module.js'], main: 'index.js' },
];

for (const p of pkgs) {
  const target = join(mods, p.dir);
  mkdirSync(target, { recursive: true });
  for (const f of p.files) cpSync(join(vendor, f), join(target, f));
  // Entry point: either one of the vendored files itself, or an index.js re-export shim
  if (!p.files.includes(p.main)) writeFileSync(join(target, p.main), `export * from './${p.files[0]}';\n`);
  writeFileSync(join(target, 'package.json'), JSON.stringify({ name: p.name, version: p.version, type: 'module', main: p.main }));
  if (!existsSync(join(target, p.main))) throw new Error('prepare-test: missing ' + p.main);
}
console.log('prepare-test: vendored three packages ready in node_modules/');
// Copia o compilador oficial ArchLang (node_modules/@chanmeng666/archlang)
// para vendor/archlang/, só com os módulos que o navegador carrega, minificados.
//
// Uso: npm install && npm run vendor
// Para atualizar a versão: npm install -D -E @chanmeng666/archlang@<versão> && npm run vendor

import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile, copyFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(root, 'node_modules', '@chanmeng666', 'archlang');
const dist = join(pkgDir, 'dist');
const out = join(root, 'vendor', 'archlang');

// Pontos de entrada usados pelo site: a API e o formato de link do playground.
const ENTRIES = ['index.js', 'share.js'];

const pkg = JSON.parse(await readFile(join(pkgDir, 'package.json'), 'utf8'));

// Fecho dos imports relativos (estáticos e dinâmicos). Imports sem "./"
// (fs, pdfkit, @resvg/resvg-js…) são opcionais e só rodam no Node.
async function closure(entries) {
  const seen = new Set();
  const queue = [...entries];
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    const code = await readFile(join(dist, file), 'utf8');
    const re = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](\.\/[^"']+)["']/g;
    for (const m of code.matchAll(re)) queue.push(m[1].slice(2));
  }
  return [...seen].sort();
}

const files = await closure(ENTRIES);
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const manifest = { name: pkg.name, version: pkg.version, license: pkg.license, files: {} };
let total = 0;
for (const file of files) {
  const src = await readFile(join(dist, file), 'utf8');
  const { code } = await transform(src, {
    format: 'esm',
    minify: true,
    target: 'es2022',
    legalComments: 'inline',
  });
  const banner = `/*! ${pkg.name} ${pkg.version} | ${pkg.license} | (c) Chan Meng | vendor/archlang/LICENSE */\n`;
  const text = banner + code;
  await writeFile(join(out, file), text);
  manifest.files[file] = createHash('sha256').update(text).digest('hex');
  total += text.length;
}
for (const f of ['LICENSE', 'THIRD-PARTY-NOTICES.md']) await copyFile(join(pkgDir, f), join(out, f));
await writeFile(join(out, 'VERSION.json'), JSON.stringify(manifest, null, 2) + '\n');

console.log(`${pkg.name} ${pkg.version}: ${files.length} módulos, ${(total / 1024).toFixed(0)} KiB em vendor/archlang/`);

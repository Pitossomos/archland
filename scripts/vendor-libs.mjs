// Empacota as bibliotecas de terceiros que o site carrega no navegador (sem etapa de build no
// site): cada pacote vira um módulo ES minificado em vendor/<nome>/, com as licenças e um
// VERSION.json (versões e sha256), conferidos pelos testes e pelo CI.
//
// Uso: npm install && npm run vendor
// Para atualizar: npm install -D -E <pacote>@<versão> && npm run vendor

import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Pacotes empacotados (as versões e licenças saem dos pacotes que de fato entram no arquivo). */
const BUNDLES = [
  { name: 'codemirror', entry: 'scripts/entries/codemirror.mjs', file: 'codemirror.js' },
];

/** Nome do pacote de um caminho dentro de node_modules ("node_modules/@a/b/dist/x.js" → "@a/b"). */
function packageOf(path) {
  const m = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(path);
  return m ? m[1] : null;
}

async function pkgInfo(name) {
  const dir = join(root, 'node_modules', name);
  const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
  let license = '';
  for (const f of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license', 'LICENCE']) {
    if (existsSync(join(dir, f))) { license = await readFile(join(dir, f), 'utf8'); break; }
  }
  return { name, version: pkg.version, license: pkg.license, text: license.trim() };
}

for (const b of BUNDLES) {
  const out = join(root, 'vendor', b.name);
  const res = await build({
    entryPoints: [join(root, b.entry)],
    bundle: true,
    format: 'esm',
    minify: true,
    target: 'es2022',
    legalComments: 'none',
    write: false,
    metafile: true,
    absWorkingDir: root,
    logLevel: 'warning',
  });
  const used = [...new Set(Object.keys(res.metafile.inputs).map(packageOf).filter(Boolean))].sort();
  const infos = [];
  for (const p of used) infos.push(await pkgInfo(p));
  const licenses = [...new Set(infos.map((i) => i.license || '?'))].join(', ');
  const banner = `/*! ${infos.map((i) => `${i.name} ${i.version}`).join(', ')} | ${licenses} | licenças em vendor/${b.name}/LICENSES.md */\n`;
  const code = banner + res.outputFiles[0].text;
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await writeFile(join(out, b.file), code);
  const texts = infos.map((i) => `## ${i.name} ${i.version} (${i.license})\n\n${i.text || '(sem arquivo de licença no pacote)'}\n`).join('\n');
  await writeFile(join(out, 'LICENSES.md'), `# Licenças de vendor/${b.name}/${b.file}\n\nGerado por scripts/vendor-libs.mjs.\n\n${texts}`);
  const manifest = {
    packages: Object.fromEntries(infos.map((i) => [i.name, i.version])),
    files: { [b.file]: createHash('sha256').update(code).digest('hex') },
  };
  await writeFile(join(out, 'VERSION.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`vendor/${b.name}/${b.file}: ${(code.length / 1024).toFixed(0)} KiB (${infos.length} pacotes)`);
}

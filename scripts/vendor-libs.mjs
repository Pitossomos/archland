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
  { name: 'codemirror', entries: { codemirror: 'scripts/entries/codemirror.mjs' } },
  {
    // vista 3D e GLB: dois pontos de entrada com o código comum em chunks (carregados sob demanda);
    // o compilador não entra no pacote: vem de vendor/archlang/, a mesma instância do site
    name: 'archlang3d',
    entries: { view: 'scripts/entries/archlang3d-view.mjs', glb: 'scripts/entries/archlang3d-glb.mjs' },
    core: '../archlang/index.js',
  },
];

/** Troca o import do compilador pelo módulo já incluído no site (vendor/archlang/). */
const corePlugin = (target) => ({
  name: 'archlang-core',
  setup(build) {
    build.onResolve({ filter: /^@chanmeng666\/archlang$/ }, () => ({ path: target, external: true }));
  },
});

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
  // avisos de terceiros que o pacote já traz embutidos (ex.: glTF-Transform no archlang-3d)
  let notices = '';
  for (const f of ['THIRD_PARTY_NOTICES', 'THIRD-PARTY-NOTICES.md', 'THIRD_PARTY_NOTICES.md']) {
    if (existsSync(join(dir, f))) { notices = (await readFile(join(dir, f), 'utf8')).trim(); break; }
  }
  return { name, version: pkg.version, license: pkg.license, text: license.trim(), notices };
}

for (const b of BUNDLES) {
  const out = join(root, 'vendor', b.name);
  const res = await build({
    entryPoints: Object.fromEntries(Object.entries(b.entries).map(([k, v]) => [k, join(root, v)])),
    bundle: true,
    splitting: Object.keys(b.entries).length > 1,
    format: 'esm',
    minify: true,
    target: 'es2022',
    legalComments: 'none',
    write: false,
    metafile: true,
    outdir: out,
    chunkNames: 'chunk-[hash]',
    absWorkingDir: root,
    logLevel: 'warning',
    plugins: b.core ? [corePlugin(b.core)] : [],
  });
  const used = [...new Set(Object.keys(res.metafile.inputs).map(packageOf).filter(Boolean))].sort();
  const infos = [];
  for (const p of used) infos.push(await pkgInfo(p));
  const licenses = [...new Set(infos.map((i) => i.license || '?'))].join(', ');
  const banner = `/*! ${infos.map((i) => `${i.name} ${i.version}`).join(', ')} | ${licenses} | licenças em vendor/${b.name}/LICENSES.md */\n`;
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const files = {};
  let total = 0;
  for (const f of res.outputFiles.sort((x, y) => x.path.localeCompare(y.path))) {
    const name = f.path.slice(out.length + 1);
    const code = banner + f.text;
    await writeFile(join(out, name), code);
    files[name] = createHash('sha256').update(code).digest('hex');
    total += code.length;
  }
  const texts = infos.map((i) => `## ${i.name} ${i.version} (${i.license})\n\n${i.text || '(sem arquivo de licença no pacote)'}\n${i.notices ? `\n### Avisos de terceiros incluídos no pacote\n\n${i.notices}\n` : ''}`).join('\n');
  await writeFile(join(out, 'LICENSES.md'), `# Licenças de vendor/${b.name}/\n\nGerado por scripts/vendor-libs.mjs.\n\n${texts}`);
  const manifest = { packages: Object.fromEntries(infos.map((i) => [i.name, i.version])), files };
  await writeFile(join(out, 'VERSION.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`vendor/${b.name}/: ${Object.keys(files).length} arquivo(s), ${(total / 1024).toFixed(0)} KiB (${infos.length} pacotes)`);
}

// ---------------------------------------------------------------- fontes (tipografia da interface)
// Só os subconjuntos latino e latino estendido (português) das fontes variáveis, com o CSS
// @font-face reescrito para os arquivos copiados para vendor/fonts/.
const FONTS = ['@fontsource-variable/inter', '@fontsource-variable/jetbrains-mono'];
{
  const out = join(root, 'vendor', 'fonts');
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const files = {};
  const infos = [];
  let css = '/* Gerado por scripts/vendor-libs.mjs: fontes da interface (SIL OFL 1.1, ver LICENSES.md) */\n';
  for (const name of FONTS) {
    const dir = join(root, 'node_modules', name);
    infos.push(await pkgInfo(name));
    const src = await readFile(join(dir, 'index.css'), 'utf8');
    for (const m of src.matchAll(/\/\* ([a-z0-9-]+) \*\/\s*(@font-face\s*\{[^}]*\})/g)) {
      if (!/-latin(-ext)?-wght-normal$/.test(m[1])) continue;
      const block = m[2].replace(/url\(\.\/files\/([^)]+)\)/g, (_, f) => `url(${f})`);
      css += `\n/* ${m[1]} */\n${block}\n`;
      for (const u of block.matchAll(/url\(([^)]+)\)/g)) {
        const data = await readFile(join(dir, 'files', u[1]));
        await writeFile(join(out, u[1]), data);
        files[u[1]] = createHash('sha256').update(data).digest('hex');
      }
    }
  }
  await writeFile(join(out, 'fonts.css'), css);
  files['fonts.css'] = createHash('sha256').update(css).digest('hex');
  const texts = infos.map((i) => `## ${i.name} ${i.version} (${i.license})\n\n${i.text || '(sem arquivo de licença no pacote)'}\n`).join('\n');
  await writeFile(join(out, 'LICENSES.md'), `# Licenças de vendor/fonts/\n\nGerado por scripts/vendor-libs.mjs.\n\n${texts}`);
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(join(out, 'VERSION.json'), JSON.stringify({ packages: Object.fromEntries(infos.map((i) => [i.name, i.version])), files: sorted }, null, 2) + '\n');
  console.log(`vendor/fonts/: ${Object.keys(files).length} arquivo(s) (${infos.length} pacotes)`);
}

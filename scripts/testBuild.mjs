import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { exerciseBrowser } from './testBrowser.mjs';

const read = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
const temp = await fs.mkdtemp(path.join(tmpdir(), 'forge-build-'));
const dist = path.join(temp, 'dist');

try {
  execFileSync('pnpm', ['assets'], { stdio: 'inherit' });
  for (const name of ['package.json', 'pnpm-lock.yaml', 'tsconfig.json', 'forge.svg', 'cover.svg', 'site-pages.json', 'tiles']) {
    await fs.cp(name, path.join(temp, name), { recursive: true });
  }
  await fs.symlink(path.resolve('node_modules'), path.join(temp, 'node_modules'), 'dir');
  const pkg = await read('package.json');
  const palette = `${pkg.name}@${pkg.version}`;
  const source = await read('site-pages.json');
  const [{ name, document }] = source.entries;
  const dir = path.join(temp, 'pages', name);
  await fs.mkdir(path.join(dir, 'versions'), { recursive: true });
  await fs.writeFile(path.join(dir, 'page.json'), JSON.stringify({ scopeId: 'common', accessVersion: 1, live: 1, versions: { 1: 'published' } }));
  const fixture = JSON.stringify(document).replaceAll(source.palette + '@' + source.version + '/', palette + '/');
  await fs.writeFile(path.join(dir, 'versions/1.json'), fixture);
  execFileSync('pnpm', ['exec', 'mosetta', 'build', '--root', temp, '--out', dist], { stdio: 'inherit' });

  const published = path.join(dist, 'public', palette);
  const privateDir = path.join(dist, 'private', palette);
  const publicManifest = await read(path.join(published, 'manifest.json'));
  const serverManifest = await read(path.join(privateDir, 'manifest.json'));
  const serverSide = serverManifest.entities.find(({ id }) => id === palette + '/sandbox/server');
  const tools = serverSide.offers.actions.filter((action) => action.mcp);
  assert.deepEqual(tools.map((action) => action.mcp.name).sort(), ['build_draft', 'check_code', 'release_code']);
  assert.ok(tools.every((action) => action.capabilities.includes('host.outbound') && action.input.type === 'object'));
  const sandbox = publicManifest.entities.find(({ id }) => id === palette + '/sandbox/component');
  assert.equal(sandbox.previewSize, 'wide');
  const assets = sandbox.assets;
  for (const file of ['esbuild.wasm.gz', 'worker.bundle.mjs', 'ts-libs.tgz', 'typescript.esm.mjs.gz']) {
    const emitted = assets.find((name) => name.replace(/_[a-f0-9]{8}(?=\.[^.]+$)/, '') === file);
    assert.ok(emitted, file);
    assert.ok((await fs.stat(path.join(published, 'sandbox', emitted))).size > 1024);
  }
  const pages = await read(path.join(published, 'site-pages.json'));
  assert.equal(pages.entries[0].document.pattern, '/workbench/forge');
  const { default: server } = await import(pathToFileURL(path.join(privateDir, 'sandbox/sandbox.server.mjs')).href);
  await exerciseBrowser({ dist, palette, name, assets, server });
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}

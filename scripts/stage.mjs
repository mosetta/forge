import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

const [phase, stage] = process.argv.slice(2);
const domain = new Map([['stage-cf', 'mosetta.dev'], ['stage-vps', 'mosetta.link']]).get(stage);
assert.ok(domain && ['prepare', 'publish', 'verify'].includes(phase), 'Expected prepare|publish|verify and stage-cf|stage-vps');
const api = 'https://api.' + domain;
const cabinet = 'https://platform.' + domain;
const project = 'forge';
const base = 'https://code.' + domain + '/projects/' + project + '/';
const read = async (path) => JSON.parse(await fs.readFile(path, 'utf8'));
const pkg = await read('package.json');
const release = pkg.name + '@' + pkg.version;
const pub = 'dist/public/' + release;
const cli = (...args) => execFileSync('pnpm', ['exec', 'mosetta', ...args], { stdio: 'inherit' });

async function fetchFile(key) {
  const response = await fetch(base + key, { redirect: 'error', signal: AbortSignal.timeout(30000) });
  assert.equal(response.status, 200, key);
  return Buffer.from(await response.arrayBuffer());
}

async function hasRemoteIndex(key) {
  const response = await fetch(base + key, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(15000) }).catch(() => null);
  return Boolean(response?.ok);
}

if (phase === 'prepare') {
  const buildArgs = ['build', '--root', '.', '--no-showcase'];
  if (await hasRemoteIndex('index.json')) buildArgs.push('--released', base + 'index.json');
  cli(...buildArgs);
}
const manifest = await read(pub + '/manifest.json');
const server = await read('dist/private/' + release + '/manifest.json');
assert.equal(manifest.release, pkg.version);
assert.equal(manifest.pkg, pkg.name);
const actions = server.entities.find(({ id }) => id === release + '/sandbox/server').offers.actions;
assert.deepEqual(actions.flatMap((action) => action.mcp ? [action.mcp.name] : []).sort(), ['build_draft', 'check_code', 'release_code']);
const component = manifest.entities.find(({ id }) => id === release + '/sandbox/component');
const assets = component.assets.filter((file) => !file.endsWith('.css'));
assert.deepEqual(assets.map((file) => file.replace(/_[a-f0-9]{8}(?=\.[^.]+$)/, '')).sort(),
  ['esbuild.wasm.gz', 'ts-libs.tgz', 'typescript.esm.mjs.gz', 'worker.bundle.mjs']);
for (const name of assets) assert.ok((await fs.stat(pub + '/sandbox/' + name)).size > 1024);
const pages = await read(pub + '/site-pages.json');
assert.equal(pages.entries[0].document.pattern, '/workbench/forge');

if (phase === 'publish') {
  assert.ok(process.env.MOSETTA_TOKEN, 'Provide a staging operator credential');
  const args = ['push', '--root', '.', '--target', stage, '--target-path', 'palettes/' + pkg.name, '--project', project, '--cabinet', cabinet, '--api', api, '--no-build'];
  process.env.MOSETTA_AUTH_ORIGINS = [cabinet, api].join(',');
  // A repeat may reuse identical bindings only. Check both the public and private release before writing.
  cli(...args, '--check');
  cli(...args);
}

if (phase !== 'prepare') {
  for (let attempt = 0; ; attempt++) {
    const remote = JSON.parse(await fetchFile('index.json')).palettes[pkg.name];
    if (remote?.latest === pkg.version) break;
    if (attempt === 5) throw new Error(`The catalog has ${remote?.latest} instead of ${release}`);
    await wait(2000);
  }
  const published = JSON.parse(await fetchFile(release + '/manifest.json'));
  assert.equal(published.release, pkg.version);
  assert.equal(published.entities.find(({ id }) => id === component.id).integrity, component.integrity);
  for (const file of ['site-pages.json', ...assets.map((name) => 'sandbox/' + name)]) {
    const bytes = await fetchFile(release + '/' + file);
    assert.ok(bytes.equals(await fs.readFile(pub + '/' + file)), `Mismatched public file ${file}`);
  }
}
console.log(`${release} ${phase} succeeded on ${stage}.`);

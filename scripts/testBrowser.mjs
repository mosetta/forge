import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const mime = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.tgz': 'application/gzip', '.gz': 'application/gzip',
};

async function projectApi(request) {
  const operation = new URL(request.url).pathname;
  if (operation === '/v1/palettes/example/sources') {
    if (request.method === 'GET') return Response.json({ snapshot: null, files: { 'package.json': '{}' } });
    const input = await request.json();
    assert.equal(input.base, null);
    assert.match(input.write['tiles/welcome/welcome.component.tsx'], /Hello/);
    return Response.json({ snapshot: 2 });
  }
  assert.equal(operation, '/v1/palettes/example/check');
  assert.deepEqual(await request.json(), { snapshot: 2 });
  return Response.json({ ok: true, snapshot: 2 });
}

async function serveFile(req, res, { dist, palette, name, assets, server }) {
  const request = new URL(req.url, 'http://localhost');
  const pathname = decodeURIComponent(request.pathname);
  const resource = path.basename(pathname);
  if (pathname.startsWith('/api/server-action/')) {
    const payload = [];
    for await (const chunk of req) payload.push(chunk);
    const reply = await server.fetch(new Request(request, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-mosetta-project-access': JSON.stringify({ projectId: 'example', scopeIds: [] }),
        'x-mosetta-identity': JSON.stringify({ id: 'editor', may: [{ projectId: 'example', permission: 'code.edit', scopeId: '*' }] }),
        'x-mosetta-site': btoa(JSON.stringify({ origin: request.origin, code: { api: 'https://api.test', palette: 'example' } })),
      },
      body: Buffer.concat(payload),
    }), { CALLER_OUTBOUND: { fetch: projectApi } });
    res.writeHead(reply.status, { 'content-type': 'application/json' });
    res.end(await reply.text());
    return;
  }
  let file = pathname.replace(/^\/(workbench\/)?/, '');
  if (pathname === '/workbench/forge') file = name + '.html';
  if (pathname.startsWith('/__mosetta__/forge/assets/') && assets.includes(resource)) file = `${palette}/sandbox/${resource}`;
  const publicDir = path.join(dist, 'public');
  const target = path.resolve(publicDir, file);
  assert.ok(target.startsWith(publicDir + path.sep));
  const data = await fs.readFile(target);
  res.writeHead(200, { 'content-type': mime[path.extname(target)] ?? 'application/octet-stream' });
  res.end(data);
}

export async function exerciseBrowser(fixture) {
  const server = http.createServer((req, res) => {
    serveFile(req, res, fixture).catch(() => { res.writeHead(404); res.end(); });
  });
  const browser = await chromium.launch({ headless: true });
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const page = await browser.newPage();
    page.on('pageerror', (error) => console.error(error.message));
    page.on('console', (entry) => { if (entry.type() === 'error') console.error(entry.text().slice(0, 400)); });
    page.on('response', (response) => { if (!response.ok()) console.warn(response.status(), response.url()); });
    await page.goto(origin + '/workbench/forge');
    const field = page.locator('[data-test-id="forge-editor"]');
    await field.waitFor({ timeout: 10000 });
    assert.match(await field.inputValue(), /Welcome to my site/);
    const output = page.locator('[data-test-id="forge-output"]');
    await page.getByRole('button', { name: 'Check locally' }).click();
    await output.filter({ hasText: 'Syntax check passed' }).waitFor({ timeout: 20000 }).catch(async (error) => {
      console.error(await output.textContent());
      throw error;
    });
    await field.fill('const invalid = ;');
    await page.getByRole('button', { name: 'Check locally' }).click();
    await output.filter({ hasText: 'Unexpected' }).waitFor({ timeout: 20000 });
    assert.ok(await page.getByRole('button', { name: 'Build on server' }).isDisabled());
    await field.fill('export const welcome = "Hello";');
    await page.getByRole('button', { name: 'Save snapshot' }).click();
    await page.getByRole('button', { name: 'Build on server' }).click();
    await output.filter({ hasText: 'Snapshot 2 built successfully' }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.context().addCookies([{ url: origin, name: 'mosetta_theme', value: 'light' }]);
    // No registry traffic is necessary to typecheck a self-contained file in the in-memory worker.
    await page.route('**/server/readSources', (route) => route.fulfill({ json: {
      snapshot: 3,
      files: {
        'package.json': JSON.stringify({ name: 'example', version: '0.0.1', exports: { './welcome': './tiles/welcome/welcome.component.tsx' } }),
        'pnpm-lock.yaml': JSON.stringify({ lockfileVersion: '9.0', importers: { '.': {} }, packages: {}, snapshots: {} }),
        'tiles/welcome/welcome.component.tsx': 'export const count: number = "hello";',
      },
    } }));
    await page.reload();
    await field.waitFor();
    assert.match(await field.inputValue(), /count: number/);
    assert.equal(await page.locator('[data-test-id="forge-sandbox"]').getAttribute('data-theme'), 'light');
    await page.getByRole('button', { name: 'Check locally' }).click();
    await output.filter({ hasText: 'TS2322' }).waitFor({ timeout: 20000 }).catch(async (error) => {
      console.error(await output.textContent());
      throw error;
    });
    console.log('Managed Forge page, browser WASM, TypeScript, syntax errors, snapshot and server build controls passed.');
  } finally {
    await browser.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

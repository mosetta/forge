import { describe, expect, it, vi } from 'vitest';
import side from '../tiles/sandbox/sandbox.server';

const projectId = 'green';
const api = 'https://api.test';
const site = btoa(JSON.stringify({ origin: 'https://green.test', code: { api, palette: '@green/theme' } }));
const access = JSON.stringify({ projectId, scopeIds: ['common'] });

const examples = [
  // @action:forge.sandbox.read-sources
  ['readSources', 'sources', {}, { snapshot: 7, files: {} }, { snapshot: 7, files: {} }],
  // @action:forge.sandbox.save-sources
  ['saveSources', 'sources', { base: 7, write: { 'a.ts': 'x' } }, { snapshot: 8 }, { snapshot: 8 }],
  // @action:forge.sandbox.check-code
  ['checkCode', 'check', { snapshot: 8 }, { ok: true, snapshot: 8 }, { ok: true }],
  // @action:forge.sandbox.build-draft
  ['buildDraft', 'draft', { channel: 'quick' }, { draft: { id: 'abc456', version: '0.0.1' } }, { ok: true, draft: 'abc456', override: '@green/theme:abc456' }],
  // @action:forge.sandbox.release-code
  ['releaseCode', 'release', {}, { ok: true, release: { fresh: ['welcome'] } }, { ok: true, released: ['welcome'] }],
] as const;

describe('Project-bound Forge server actions', () => {
  for (const [action, route, input, reply, expected] of examples) {
    it(`${action} checks identity, schema, project and service status`, async () => {
      const permission = action === 'releaseCode' ? 'code.release' : 'code.edit';
      const grant = { projectId, permission, scopeId: '*' };
      const send = vi.fn<(request: Request) => Promise<Response>>().mockResolvedValueOnce(Response.json(reply));
      const call = (options: { may?: unknown; input?: unknown; anonymous?: true; access?: string } = {}) => side.fetch(new Request(
        `https://green.test/api/server-action/@mosetta/forge@0.0.1/sandbox/server/${action}`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-mosetta-project-access': options.access ?? access,
            'x-mosetta-site': site,
            ...options.anonymous ? {} : { 'x-mosetta-identity': JSON.stringify({ id: 'person', may: options.may ?? [grant] }) },
          },
          body: JSON.stringify(options.input ?? input),
        },
      ), { CALLER_OUTBOUND: { fetch: send } });
      expect((await call({ anonymous: true })).status).toBe(401);
      expect((await call({ may: [{ ...grant, projectId: 'other' }] })).status).toBe(403);
      expect((await call({ may: [{ ...grant, scopeId: 'common' }] })).status).toBe(403);
      expect((await call({ may: [{ ...grant, permission: action === 'releaseCode' ? 'code.edit' : 'content.edit' }] })).status).toBe(403);
      expect((await call({ access: 'broken' })).status).toBe(403);
      expect((await call({ input: { ...input, site: 'other' } })).status).toBe(400);
      expect(send).not.toHaveBeenCalled();
      const response = await call();
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject(expected);
      const [request] = send.mock.calls[0];
      expect(request.url).toBe(`${api}/v1/palettes/@green/theme/${route}`);
      expect(request.method).toBe(action === 'readSources' ? 'GET' : 'POST');
      if (request.method === 'POST') expect(await request.json()).toEqual(input);
      send.mockResolvedValueOnce(Response.json({ error: { message: 'Conflict' } }, { status: 409 }));
      expect((await call()).ok).toBe(false);
      if (route !== 'sources') {
        send.mockResolvedValueOnce(Response.json({ ok: false, stage: 'typecheck', output: 'a.ts:4' }, { status: 422 }));
        expect(await (await call()).json()).toMatchObject({ ok: false, stage: 'typecheck', output: 'a.ts:4' });
      }
    });
  }
});

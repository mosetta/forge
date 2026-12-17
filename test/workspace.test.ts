import { describe, expect, it, vi } from 'vitest';
import pkg from '../package.json';
import pages from '../site-pages.json';
import { Workspace } from '../tiles/sandbox/workspace';
import type { IWorkspacePort } from '../tiles/sandbox/workspace';

function ports(): IWorkspacePort {
  return {
    read: vi.fn().mockResolvedValue({ snapshot: null, files: { 'package.json': '{}' } }),
    save: vi.fn().mockResolvedValue({ snapshot: 8 }),
    local: vi.fn().mockResolvedValue('Passed locally'),
    check: vi.fn().mockResolvedValue({ ok: true, snapshot: 8 }),
    draft: vi.fn().mockResolvedValue({ ok: true, draft: 'quick', look: 'https://project.test/draft' }),
  };
}

describe('Forge workspace', () => {
  it('mounts the sandbox in a locked Workbench page @ui:forge.shell.managed-page', () => {
    expect(pages.version).toBe(pkg.version);
    expect(pages.entries[0]).toMatchObject({
      kind: 'pages', locked: true,
      document: { pattern: '/workbench/forge', reference: `@mosetta/forge@${pkg.version}/shell`, children: [{ reference: `@mosetta/forge@${pkg.version}/sandbox` }] },
    });
  });

  it('saves first edits and pins builds to the saved revision @ui:forge.sandbox.edit-and-build', async () => {
    const port = ports();
    const workspace = new Workspace(port);
    const changed = vi.fn();
    const stop = workspace.subscribe(changed);
    await workspace.open();
    const { path } = workspace.snapshot();
    expect(path).toBe('tiles/welcome/welcome.component.tsx');
    workspace.edit('export default "hello";');
    await workspace.local();
    expect(workspace.snapshot().output).toBe('Passed locally');
    await workspace.build('check');
    expect(port.check).not.toHaveBeenCalled();
    const saving = workspace.save();
    workspace.edit('lost edit');
    await workspace.save();
    await saving;
    expect(port.save).toHaveBeenCalledExactlyOnceWith({ base: null, write: { [path]: 'export default "hello";' } });
    await workspace.build('check');
    await workspace.build('draft');
    expect(port.check).toHaveBeenCalledWith({ snapshot: 8 });
    expect(port.draft).toHaveBeenCalledWith({ snapshot: 8 });
    expect(workspace.snapshot().preview).toBe('https://project.test/draft');
    stop();
    changed.mockClear();
    workspace.select('package.json');
    workspace.edit('{"version":"1.0.0"}');
    expect(changed).not.toHaveBeenCalled();
    expect(workspace.snapshot().preview).toBeUndefined();
  });

  it('keeps unsaved code on conflicts and surfaces diagnostics @ui:forge.sandbox.errors', async () => {
    const port = ports();
    vi.mocked(port.read).mockResolvedValue({ snapshot: 3, files: { 'a.ts': 'hi' } });
    vi.mocked(port.save).mockRejectedValueOnce(new Error('Snapshot changed'));
    vi.mocked(port.check).mockResolvedValue({ ok: false, stage: 'typecheck', output: 'TS1234' });
    vi.mocked(port.draft).mockResolvedValue({ ok: true, look: 'javascript:example()' });
    const workspace = new Workspace(port);
    await workspace.open();
    workspace.edit('new code');
    await workspace.save();
    expect(workspace.snapshot()).toMatchObject({ busy: null, failed: true, snapshot: 3, output: 'Snapshot changed', files: { 'a.ts': 'new code' } });
    await workspace.save();
    expect(port.save).toHaveBeenLastCalledWith({ base: 3, write: { 'a.ts': 'new code' } });
    await workspace.build('check');
    expect(workspace.snapshot().output).toContain('TS1234');
    expect(workspace.snapshot().failed).toBe(true);
    await workspace.build('draft');
    expect(workspace.snapshot().preview).toBeUndefined();
  });
});

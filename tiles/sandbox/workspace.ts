import { Errors } from '@mosetta/core';
import type { IBuildInput, IBuildReport, IDraftInput, ISourceEdit, ISourceTree } from './sandboxCommon';

const START = 'tiles/welcome/welcome.component.tsx';
const WELCOME = `import { defineComponentSide } from '@mosetta/react';

export default defineComponentSide({
  Component() {
    return <h1>Welcome to my site</h1>;
  },
  defaultSettings() {
    return {};
  },
});
`;

export interface IWorkspacePort {
  read(): Promise<ISourceTree>;
  save(input: ISourceEdit): Promise<{ snapshot: number }>;
  check(input: IBuildInput): Promise<IBuildReport>;
  draft(input: IDraftInput): Promise<IBuildReport>;
  local(tree: ISourceTree, path: string): Promise<string>;
}

interface IWorkspaceState extends ISourceTree {
  readonly path: string;
  readonly busy: string | null;
  readonly failed: boolean;
  readonly output: string;
  readonly preview?: string;
}

/** Keep edits local until an explicit save. Builds use the exact saved snapshot number. */
export class Workspace {
  private readonly subscribers = new Set<() => void>();
  private saved: ISourceTree['files'] = {};
  private state: IWorkspaceState = { path: '', files: {}, snapshot: null, busy: null, failed: false, output: '' };

  constructor(private readonly port: IWorkspacePort) {}

  subscribe = (listener: () => void) => {
    this.subscribers.add(listener);
    return () => { this.subscribers.delete(listener); };
  };

  snapshot = () => this.state;

  private changed(files: ISourceTree['files']): boolean {
    return Object.keys(files).some((path) => files[path] !== this.saved[path]);
  }

  get dirty() {
    return this.changed(this.state.files);
  }

  private update(patch: Partial<IWorkspaceState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.subscribers) listener();
  }

  private async run(label: string, action: () => Promise<void>) {
    if (this.state.busy) return;
    this.update({ busy: label, output: '', failed: false, preview: undefined });
    try {
      await action();
    } catch (error) {
      this.update({ failed: true, output: Errors.toError(error).message });
    } finally {
      this.update({ busy: null });
    }
  }

  open() {
    return this.run('Opening project…', async () => {
      const tree = await this.port.read();
      this.saved = tree.files;
      const path = Object.keys(tree.files).find((key) => key.endsWith('.component.tsx'));
      const fresh = tree.snapshot === null && !path;
      const files = fresh ? { ...tree.files, [START]: WELCOME } : tree.files;
      this.update({
        ...tree, files, path: fresh ? START : path ?? Object.keys(files)[0] ?? '',
        output: fresh ? 'A welcome tile is ready to edit. Save it to create the first snapshot.' : 'Ready to check your code.',
      });
    });
  }

  select(path: string) {
    if (!this.state.busy && Object.hasOwn(this.state.files, path)) this.update({ path });
  }

  edit(text: string) {
    if (this.state.busy || !this.state.path) return;
    const files = { ...this.state.files, [this.state.path]: text };
    const dirty = this.changed(files);
    this.update({ files, preview: undefined, output: dirty ? 'Unsaved changes.' : 'Ready to check your code.', failed: false });
  }

  save() {
    return this.run('Saving snapshot…', async () => {
      const { files, snapshot: base } = this.state;
      const write = Object.fromEntries(Object.entries(files).filter(([path, text]) => this.saved[path] !== text));
      const { snapshot } = await this.port.save({ base, write });
      this.saved = files;
      this.update({ snapshot, output: `Saved snapshot ${snapshot}.` });
    });
  }

  local() {
    return this.run('Checking in this browser…', async () => {
      this.update({ output: await this.port.local(this.state, this.state.path) });
    });
  }

  build(mode: 'check' | 'draft') {
    const { snapshot } = this.state;
    if (this.dirty || snapshot === null) return;
    return this.run(mode === 'draft' ? 'Building preview…' : 'Building on server…', async () => {
      const report = await this.port[mode]({ snapshot });
      const pass = report.draft ? `Created draft ${report.draft}.` : `Snapshot ${snapshot} built successfully.`;
      const summary = report.ok ? pass : report.refused ?? `Build failed at ${report.stage ?? 'the compiler'}.`;
      const preview = report.ok && report.look?.startsWith('https://') ? report.look : undefined;
      this.update({ failed: !report.ok, output: [summary, report.output].filter(Boolean).join('\n'), preview });
    });
  }
}

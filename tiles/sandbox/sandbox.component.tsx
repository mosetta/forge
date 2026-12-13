/**
 * @ui-surface forge.sandbox — Edit project code and check a file or build the saved palette
 * @ui-case forge.sandbox.edit-and-build — New and existing files stay isolated until save and builds use the saved revision
 * @ui-case forge.sandbox.errors — Conflicts and diagnostics keep edits intact and re-enable controls
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { defineComponentSide, useIsPreviewMode } from '@mosetta/react';
import { useServerActionCall } from '@mosetta/react/server-action';
import { Composer, usePlatformTheme } from '@mosetta/ui';
import '@mosetta/ui/platform-theme.css';
import '@mosetta/ui/composer.css';
import { buildDraft, checkCode, readSources, saveSources } from './sandboxCommon';
import { LocalCheck } from './localCheck';
import { Workspace } from './workspace';
import './sandbox.styles.css';

function Sandbox() {
  const preview = useIsPreviewMode();
  const read = useServerActionCall(readSources);
  const save = useServerActionCall(saveSources);
  const check = useServerActionCall(checkCode);
  const draft = useServerActionCall(buildDraft);
  const { theme } = usePlatformTheme({ scope: 'platform', isolated: preview || undefined });
  const [dictating, setDictating] = useState(false);
  const [local] = useState(() => new LocalCheck());
  const [editor] = useState(() => new Workspace({
    read: preview ? async () => ({ snapshot: null, files: {} }) : () => read({}),
    save, check, draft, local: (tree, path) => local.check(tree, path),
  }));
  const state = useSyncExternalStore(editor.subscribe, editor.snapshot, editor.snapshot);
  useEffect(() => {
    void editor.open();
    return () => local.dispose();
  }, [editor, local]);
  const { busy, files, path, output, failed, snapshot } = state;
  const frozen = !!busy || dictating || preview;
  const canBuild = !frozen && !editor.dirty && snapshot !== null;
  return (
    <main className="forge" data-theme={theme} data-test-id="forge-sandbox" aria-busy={!!busy}>
      <div className="forge-page">
        <header className="forge-header">
          <a href="/workbench">← Workbench</a>
          <span>{snapshot ? `Snapshot ${snapshot}` : 'New palette'}{editor.dirty && '\u00a0· Unsaved'}</span>
        </header>
        <h1>Forge</h1>
        <p>Check edits in your browser or build a saved snapshot on the server. Drafts leave the live site unchanged.</p>
        <section className="forge-code">
          <nav aria-label="Source files">
            <h2>Files</h2>
            {Object.keys(files).sort().map((file) => (
              <button key={file} type="button" disabled={frozen} aria-current={path === file || undefined}
                      data-test-id="forge-file" onClick={() => editor.select(file)}>{file}</button>
            ))}
          </nav>
          <div className="forge-editor">
            <h2>{path || 'Project code'}</h2>
            {path && <Composer key={path} size="roomy" value={files[path]} onChange={(text) => editor.edit(text)}
                               onDictating={setDictating} disabled={!!busy || preview} testId="forge-editor"
                               rows={12} maxHeight={480} placeholder="Enter source code" />}
          </div>
        </section>
        <div className="forge-toolbar">
          {path ? <>
            <button type="button" disabled={frozen} data-test-id="forge-local" onClick={() => void editor.local()}>Check locally</button>
            <button type="button" disabled={frozen || (!editor.dirty && snapshot !== null)}
                    data-test-id="forge-save" onClick={() => void editor.save()}>Save snapshot</button>
            <button type="button" disabled={!canBuild} data-test-id="forge-check" onClick={() => void editor.build('check')}>Build on server</button>
            <button type="button" disabled={!canBuild} data-test-id="forge-draft" onClick={() => void editor.build('draft')}>Build draft</button>
          </> : <button type="button" disabled={frozen} onClick={() => void editor.open()}>Reload files</button>}
        </div>
        <section className="forge-output" aria-live="polite">
          <h2>Output</h2>
          <pre data-failed={failed} data-test-id="forge-output">{busy ?? output}</pre>
          {state.preview && <a href={state.preview} target="_blank" rel="noreferrer">Open preview ↗</a>}
        </section>
      </div>
    </main>
  );
}

export default defineComponentSide({ Component: Sandbox, defaultSettings: () => ({}) });

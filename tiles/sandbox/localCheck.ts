import { BrowserForgeClient, ForgeBuildError, lockMatchesPackageJson } from '@mosetta/browser-forge';
import worker from './assets/worker.bundle.mjs';
import wasm from './assets/esbuild.wasm.gz';
import ts from './assets/typescript.esm.mjs.gz';
import libs from './assets/ts-libs.tgz';
import type { ISourceTree } from './sandboxCommon';

const BASE = '/__mosetta__/forge';

// Browsers only start dedicated workers from their own origin. Keep the immutable asset
// name as a version check while the project host resolves its approved Forge manifest.
function localAsset(url: string): string {
  const name = new URL(url).pathname.split('/').pop()!;
  return BASE + '/assets/' + name;
}

function checkFile(path: string, text: string): Promise<string> {
  const webWorker = new Worker(localAsset(worker), { type: 'module' });
  return new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => {
      webWorker.terminate();
      reject(new ForgeBuildError('Syntax check timed out.'));
    }, 45_000);
    const finish = (error?: string) => {
      clearTimeout(timeout);
      webWorker.terminate();
      if (error) reject(new ForgeBuildError(error));
      else resolve(`Syntax check passed for ${path}. Save a snapshot to build the full palette on the server.`);
    };
    webWorker.onerror = (event) => finish(event.message || 'The compiler failed to start.');
    webWorker.onmessage = (event) => finish(event.data.ok ? undefined : event.data.error || 'Syntax check failed.');
    webWorker.postMessage({ id: 1, op: 'syntax', payload: { path, text, esbuildWasmUrl: localAsset(wasm) } });
  });
}

/** Check unsaved files locally, with no writes to the project or its lockfile. */
export class LocalCheck {
  private client?: BrowserForgeClient;

  async check(tree: ISourceTree, path: string): Promise<string> {
    if (!BrowserForgeClient.isSupported()) throw new ForgeBuildError('This browser does not support WebAssembly workers.');
    const { files } = tree;
    if (!lockMatchesPackageJson(files['package.json'], files['pnpm-lock.yaml']) || files['mosetta.build.mjs']) {
      return checkFile(path, files[path]);
    }
    this.client ??= new BrowserForgeClient({
      assets: {
        workerUrl: localAsset(worker), esbuildWasmUrl: localAsset(wasm),
        typescriptUrl: localAsset(ts), tsLibsUrl: localAsset(libs),
      },
      tarballUrl: (name, version) => `${BASE}/npm/${encodeURIComponent(name)}/${encodeURIComponent(version)}.tgz`,
    });
    const report = await this.client.checkPalette({ files, released: [] });
    if (!report.ok) throw new ForgeBuildError(report.output || 'The local build failed.');
    return `Local build passed in ${Math.round(report.times.totalMs)} ms.\n${report.output}`;
  }

  dispose(): void { this.client?.dispose(); }
}

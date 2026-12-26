import { ForgeBuildError } from '@mosetta/browser-forge';

const DEFAULT_SYNTAX_TIMEOUT_MS = 120_000;

export interface ISyntaxWorkerOptions {
  readonly workerUrl: string;
  readonly wasmUrl: string;
  readonly timeoutMs?: number;
  readonly createWorker?: (url: string) => Worker;
}

/** Keeps a single warm syntax Worker across local checks so esbuild.wasm.gz is only fetched once per session. */
export class SyntaxWorkerRunner {
  private worker?: Worker;
  private nextId = 0;

  constructor(private readonly options: ISyntaxWorkerOptions) {}

  check(path: string, text: string): Promise<string> {
    const createWorker = this.options.createWorker ?? ((url: string) => new Worker(url, { type: 'module' }));
    const webWorker = this.worker ??= createWorker(this.options.workerUrl);
    const id = ++this.nextId;
    const timeoutMs = this.options.timeoutMs ?? DEFAULT_SYNTAX_TIMEOUT_MS;
    return new Promise<string>((resolve, reject) => {
      const resetWorker = () => {
        if (this.worker === webWorker) this.worker = undefined;
        webWorker.terminate();
      };
      const timeout = setTimeout(() => {
        resetWorker();
        reject(new ForgeBuildError('Syntax check timed out.'));
      }, timeoutMs);
      const finish = (error?: string, fatal = false) => {
        clearTimeout(timeout);
        webWorker.onerror = null;
        webWorker.onmessage = null;
        if (fatal) resetWorker();
        if (error) reject(new ForgeBuildError(error));
        else resolve(`Syntax check passed for ${path}. Save a snapshot to build the full palette on the server.`);
      };
      webWorker.onerror = (event) => finish(event.message || 'The compiler failed to start.', true);
      webWorker.onmessage = (event) => {
        if (event.data?.id !== id) return;
        finish(event.data.ok ? undefined : event.data.error || 'Syntax check failed.');
      };
      webWorker.postMessage({ id, op: 'syntax', payload: { path, text, esbuildWasmUrl: this.options.wasmUrl } });
    });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = undefined;
  }
}

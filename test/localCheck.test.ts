import { describe, expect, it } from 'vitest';
import { SyntaxWorkerRunner } from '../tiles/sandbox/syntaxWorker';

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  posted: unknown[] = [];

  constructor(public readonly url: string) {}

  postMessage(message: { id: number; payload: { text: string } }): void {
    this.posted.push(message);
    queueMicrotask(() => {
      if (message.payload.text.includes('CRASH')) {
        this.onerror?.({ message: 'worker crashed' } as ErrorEvent);
        return;
      }
      if (message.payload.text.includes('SYNTAX_ERR')) {
        this.onmessage?.({ data: { id: message.id, ok: false, error: 'Unexpected token' } } as MessageEvent);
        return;
      }
      this.onmessage?.({ data: { id: message.id, ok: true } } as MessageEvent);
    });
  }

  terminate(): void {
    this.terminated = true;
  }
}

describe('SyntaxWorkerRunner warm worker reuse', () => {
  it('reuses a warm worker across checks, resets on crash, and terminates on dispose', async () => {
    const instances: FakeWorker[] = [];
    const runner = new SyntaxWorkerRunner({
      workerUrl: '/__mosetta__/forge/assets/worker.bundle_12345678.mjs',
      wasmUrl: '/__mosetta__/forge/assets/esbuild.wasm_12345678.gz',
      createWorker: (url) => {
        const w = new FakeWorker(url);
        instances.push(w);
        return w as unknown as Worker;
      },
    });

    expect(await runner.check('a.tsx', 'export const a = 1;')).toContain('Syntax check passed for a.tsx');
    expect(instances).toHaveLength(1);
    expect(instances[0].terminated).toBe(false);

    // Syntax error keeps the warm worker alive for the next check.
    await expect(runner.check('a.tsx', 'SYNTAX_ERR')).rejects.toThrow('Unexpected token');
    expect(instances).toHaveLength(1);
    expect(instances[0].terminated).toBe(false);

    // Subsequent check reuses the same worker without re-downloading WASM.
    expect(await runner.check('a.tsx', 'export const a = 2;')).toContain('Syntax check passed for a.tsx');
    expect(instances).toHaveLength(1);
    expect(instances[0].posted).toHaveLength(3);

    // Fatal worker error terminates and clears the cached worker so the next check recovers.
    await expect(runner.check('a.tsx', 'CRASH')).rejects.toThrow('worker crashed');
    expect(instances[0].terminated).toBe(true);

    expect(await runner.check('a.tsx', 'export const a = 3;')).toContain('Syntax check passed for a.tsx');
    expect(instances).toHaveLength(2);

    runner.dispose();
    expect(instances[1].terminated).toBe(true);
  });
});

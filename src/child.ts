import '@shigen/polyfill-symbol-dispose';
import type {Readable, Writable} from 'node:stream';
import type {ChildHandle} from './impl/types.js';
import type {ExitStatus, Output} from './types.js';

const handleRegistry = new FinalizationRegistry((handle: ChildHandle) => {
  handle.kill();
});

export class RemoteChild {
  readonly stdin: Writable | null;
  readonly stdout: Readable | null;
  readonly stderr: Readable | null;

  private readonly handle: ChildHandle;

  constructor(handle: ChildHandle) {
    this.handle = handle;
    this.stdin = handle.stdin;
    this.stdout = handle.stdout;
    this.stderr = handle.stderr;

    handleRegistry.register(this, handle, this);
  }

  wait(): Promise<ExitStatus> {
    handleRegistry.unregister(this);
    this.stdin?.end();
    return this.handle.wait();
  }

  async waitWithOutput(): Promise<Output> {
    this.stdin?.end();

    const [stdout, stderr, status] = await Promise.all([
      this.collectStream(this.stdout),
      this.collectStream(this.stderr),
      this.wait(),
    ]);

    return {status, stdout, stderr};
  }

  kill(): void {
    handleRegistry.unregister(this);
    this.handle.kill();
  }

  [Symbol.dispose](): void {
    this.kill();
  }

  private collectStream(stream: Readable | null): Promise<Buffer> {
    if (!stream) {
      return Promise.resolve(Buffer.alloc(0));
    }

    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', () => resolve(Buffer.concat(chunks)));
      stream.on('error', reject);
    });
  }
}

import type {Readable, Writable} from 'node:stream';
import type {Stdio} from '../stdio.js';
import type {ExitStatus} from '../types.js';

export interface ChildHandle {
  readonly stdin: Writable | null;
  readonly stdout: Readable | null;
  readonly stderr: Readable | null;
  wait(): Promise<ExitStatus>;
  kill(): void;
}

export interface CommandImpl {
  spawn(
    controlSocket: string,
    destination: string,
    program: string,
    argList: string[],
    options: {subsystem?: boolean},
    stdinCfg: Stdio,
    stdoutCfg: Stdio,
    stderrCfg: Stdio,
  ): Promise<ChildHandle>;
}

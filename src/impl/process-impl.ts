import {spawn, type ChildProcess, type StdioOptions} from 'node:child_process';
import type {Readable, Writable} from 'node:stream';
import type {ChildHandle, CommandImpl} from './types.js';
import type {Stdio} from '../stdio.js';
import type {ExitStatus} from '../types.js';
import {DisconnectedError} from '../error.js';

const childRegistry = new FinalizationRegistry((child: ChildProcess) => {
  if (child.exitCode === null) {
    child.kill();
  }
});

class ProcessChildHandle implements ChildHandle {
  readonly stdin: Writable | null;
  readonly stdout: Readable | null;
  readonly stderr: Readable | null;
  private readonly child: ChildProcess;
  private registered: boolean = true;

  constructor(child: ChildProcess) {
    this.child = child;
    this.stdin = child.stdin ?? null;
    this.stdout = child.stdout ?? null;
    this.stderr = child.stderr ?? null;

    childRegistry.register(this, child, this);
  }

  wait(): Promise<ExitStatus> {
    if (this.registered) {
      childRegistry.unregister(this);
      this.registered = false;
    }

    this.stdin?.end();

    return new Promise((resolve, reject) => {
      if (this.child.exitCode !== null) {
        const code = this.child.exitCode;
        if (code === 255) {
          reject(new DisconnectedError());
        } else {
          resolve({code, success: code === 0});
        }
        return;
      }

      this.child.on('close', (code, _signal) => {
        if (code === 255) {
          reject(new DisconnectedError());
          return;
        }
        if (code === null) {
          resolve({code: null, success: false});
        } else {
          resolve({code, success: code === 0});
        }
      });

      this.child.on('error', err => {
        reject(err);
      });
    });
  }

  kill(): void {
    if (this.registered) {
      childRegistry.unregister(this);
      this.registered = false;
    }
    this.child.kill();
  }
}

export function buildSshArgs(
  controlSocket: string,
  destination: string,
  program: string,
  argList: string[],
  options: {subsystem?: boolean},
): string[] {
  const args: string[] = [
    '-S',
    controlSocket,
    '-o',
    'BatchMode=yes',
    '-T',
    '-p',
    '9',
  ];

  if (options.subsystem) {
    args.push('-s');
  }

  args.push('--', destination, program, ...argList);

  return args;
}

export class ProcessCommandImpl implements CommandImpl {
  async spawn(
    controlSocket: string,
    destination: string,
    program: string,
    argList: string[],
    options: {subsystem?: boolean},
    stdinCfg: Stdio,
    stdoutCfg: Stdio,
    stderrCfg: Stdio,
  ): Promise<ChildHandle> {
    const sshArgs = buildSshArgs(
      controlSocket,
      destination,
      program,
      argList,
      options,
    );

    const stdio: StdioOptions = [stdinCfg, stdoutCfg, stderrCfg];

    const child = spawn('ssh', sshArgs, {stdio});
    return new ProcessChildHandle(child);
  }
}

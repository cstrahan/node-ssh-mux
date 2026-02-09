import net from 'node:net';
import type {Readable, Writable} from 'node:stream';
import {
  MuxConnection,
  EstablishedSession,
  createPipe,
  closeFd,
  openDevNull,
} from 'openssh-mux-client';
import type {SessionStatus} from 'openssh-mux-client';
import type {ChildHandle, CommandImpl} from './types.js';
import type {Stdio} from '../stdio.js';
import type {ExitStatus} from '../types.js';

interface ResolvedStdin {
  /** FD to send to mux master (stdin of remote process) */
  muxFd: number;
  /** User-facing writable stream, or null */
  stream: Writable | null;
  /** Whether to close muxFd after sending */
  closeMuxFd: boolean;
}

interface ResolvedOutput {
  /** FD to send to mux master (stdout/stderr of remote process) */
  muxFd: number;
  /** User-facing readable stream, or null */
  stream: Readable | null;
  /** Whether to close muxFd after sending */
  closeMuxFd: boolean;
}

function resolveStdin(cfg: Stdio): ResolvedStdin {
  switch (cfg) {
    case 'pipe': {
      const [readFd, writeFd] = createPipe();
      const stream = new net.Socket({
        fd: writeFd,
        writable: true,
        readable: false,
      });
      return {muxFd: readFd, stream, closeMuxFd: true};
    }
    case 'ignore': {
      const fd = openDevNull();
      return {muxFd: fd, stream: null, closeMuxFd: true};
    }
    case 'inherit': {
      return {muxFd: 0, stream: null, closeMuxFd: false};
    }
  }
}

function resolveOutput(cfg: Stdio, inheritFd: number): ResolvedOutput {
  switch (cfg) {
    case 'pipe': {
      const [readFd, writeFd] = createPipe();
      const stream = new net.Socket({
        fd: readFd,
        writable: false,
        readable: true,
      });
      return {muxFd: writeFd, stream, closeMuxFd: true};
    }
    case 'ignore': {
      const fd = openDevNull();
      return {muxFd: fd, stream: null, closeMuxFd: true};
    }
    case 'inherit': {
      return {muxFd: inheritFd, stream: null, closeMuxFd: false};
    }
  }
}

function sessionStatusToExitStatus(status: SessionStatus): ExitStatus {
  if (status.type === 'ttyAllocFail') {
    return {code: null, success: false};
  }
  const exitValue = status.exitValue;
  if (exitValue === null) {
    return {code: null, success: false};
  }
  return {code: exitValue, success: exitValue === 0};
}

class NativeMuxChildHandle implements ChildHandle {
  readonly stdin: Writable | null;
  readonly stdout: Readable | null;
  readonly stderr: Readable | null;
  private session: EstablishedSession | null;

  constructor(
    session: EstablishedSession,
    stdin: Writable | null,
    stdout: Readable | null,
    stderr: Readable | null,
  ) {
    this.session = session;
    this.stdin = stdin;
    this.stdout = stdout;
    this.stderr = stderr;
  }

  async wait(): Promise<ExitStatus> {
    if (!this.session) {
      return {code: null, success: false};
    }

    this.stdin?.end();

    try {
      const status = await this.session.wait();
      return sessionStatusToExitStatus(status);
    } finally {
      await this.session.close();
      this.session = null;
    }
  }

  kill(): void {
    if (this.session) {
      this.session.close().catch(() => {});
      this.session = null;
    }
  }
}

export class NativeMuxCommandImpl implements CommandImpl {
  async spawn(
    controlSocket: string,
    _destination: string,
    program: string,
    argList: string[],
    options: {subsystem?: boolean},
    stdinCfg: Stdio,
    stdoutCfg: Stdio,
    stderrCfg: Stdio,
  ): Promise<ChildHandle> {
    const cmd = [program, ...argList].join(' ');

    const stdinResolved = resolveStdin(stdinCfg);
    const stdoutResolved = resolveOutput(stdoutCfg, 1);
    const stderrResolved = resolveOutput(stderrCfg, 2);

    let session: EstablishedSession;
    try {
      const conn = await MuxConnection.connect(controlSocket);
      session = await conn.openNewSession(
        {cmd, subsystem: options.subsystem, term: ''},
        [stdinResolved.muxFd, stdoutResolved.muxFd, stderrResolved.muxFd],
      );
    } finally {
      // Close our copies of FDs sent to the mux master.
      // The master has its own copies via SCM_RIGHTS.
      // This is critical for pipe EOF to work correctly.
      if (stdinResolved.closeMuxFd) closeFd(stdinResolved.muxFd);
      if (stdoutResolved.closeMuxFd) closeFd(stdoutResolved.muxFd);
      if (stderrResolved.closeMuxFd) closeFd(stderrResolved.muxFd);
    }

    return new NativeMuxChildHandle(
      session,
      stdinResolved.stream,
      stdoutResolved.stream,
      stderrResolved.stream,
    );
  }
}

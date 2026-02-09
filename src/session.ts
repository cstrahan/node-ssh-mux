import '@shigen/polyfill-symbol-dispose';
import * as fsp from 'node:fs/promises';
import {MuxConnection, ForwardType as MuxForwardType} from 'openssh-mux-client';
import type {Socket as MuxSocket} from 'openssh-mux-client';
import {Command} from './command.js';
import {ProcessCommandImpl} from './impl/process-impl.js';
import type {CommandImpl} from './impl/types.js';
import {SessionBuilder} from './session-builder.js';
import {shellEscape} from './escape.js';
import {DisconnectedError, SshError} from './error.js';
import {execFileAsync} from './exec.js';
import {KnownHosts, type ForwardType, type Socket} from './types.js';

interface SessionCleanupData {
  socketPath: string;
  tempDir: string;
}

async function stopMaster(socketPath: string): Promise<void> {
  try {
    await execFileAsync(
      'ssh',
      ['-S', socketPath, '-o', 'BatchMode=yes', '-O', 'exit', 'none'],
      {stdio: 'ignore'},
    );
  } catch {
    // best-effort; the master may already be gone
  }
}

async function cleanupSession(data: SessionCleanupData): Promise<void> {
  await stopMaster(data.socketPath);
  try {
    await fsp.rm(data.tempDir, {recursive: true, force: true});
  } catch {
    // best-effort
  }
}

const sessionRegistry = new FinalizationRegistry((data: SessionCleanupData) => {
  cleanupSession(data).catch(() => {});
});

export interface DetachedSession {
  controlSocket: string;
  masterLog: string | null;
}

export class Session {
  private readonly _controlSocket: string;
  private readonly tempDir: string | null;
  private readonly masterLog: string | null;
  private readonly destination: string;
  private readonly impl: CommandImpl;
  private consumed: boolean = false;

  constructor(
    controlSocket: string,
    tempDir: string | null,
    masterLog: string | null,
    destination: string,
    impl?: CommandImpl,
  ) {
    this._controlSocket = controlSocket;
    this.tempDir = tempDir;
    this.masterLog = masterLog;
    this.destination = destination;
    this.impl = impl ?? new ProcessCommandImpl();

    // Only register cleanup for sessions that own a temp dir.
    // Resumed sessions (tempDir=null) don't own the master process.
    if (tempDir) {
      sessionRegistry.register(
        this,
        {socketPath: controlSocket, tempDir},
        this,
      );
    }
  }

  private assertNotConsumed(): void {
    if (this.consumed) {
      throw new SshError('Session has been closed or detached');
    }
  }

  static async connect(
    destination: string,
    knownHosts?: KnownHosts,
  ): Promise<Session> {
    const builder = new SessionBuilder();
    if (knownHosts !== undefined) {
      builder.knownHostsCheck(knownHosts);
    }
    return builder.connect(destination);
  }

  static resume(controlSocket: string, masterLog?: string | null): Session {
    return new Session(controlSocket, null, masterLog ?? null, 'none');
  }

  get controlSocket(): string {
    return this._controlSocket;
  }

  command(program: string): Command {
    this.assertNotConsumed();
    return new Command(
      this._controlSocket,
      this.destination,
      shellEscape(program),
      {},
      this.impl,
    );
  }

  rawCommand(program: string): Command {
    this.assertNotConsumed();
    return new Command(
      this._controlSocket,
      this.destination,
      program,
      {},
      this.impl,
    );
  }

  shell(command: string): Command {
    this.assertNotConsumed();
    return new Command(
      this._controlSocket,
      this.destination,
      command,
      {},
      this.impl,
    );
  }

  subsystem(program: string): Command {
    this.assertNotConsumed();
    return new Command(
      this._controlSocket,
      this.destination,
      program,
      {subsystem: true},
      this.impl,
    );
  }

  async check(): Promise<void> {
    this.assertNotConsumed();
    const conn = await MuxConnection.connect(this._controlSocket);
    try {
      await conn.sendAliveCheck();
    } catch {
      throw new DisconnectedError();
    } finally {
      await conn.close();
    }
  }

  async requestPortForward(
    type: ForwardType,
    listen: Socket,
    connect: Socket,
  ): Promise<void> {
    this.assertNotConsumed();
    const conn = await MuxConnection.connect(this._controlSocket);
    try {
      await conn.requestPortForward(
        toMuxForwardType(type),
        toMuxSocket(listen),
        toMuxSocket(connect),
      );
    } finally {
      await conn.close();
    }
  }

  async closePortForward(
    type: ForwardType,
    listen: Socket,
    connect: Socket,
  ): Promise<void> {
    this.assertNotConsumed();
    const conn = await MuxConnection.connect(this._controlSocket);
    try {
      await conn.closePortForward(
        toMuxForwardType(type),
        toMuxSocket(listen),
        toMuxSocket(connect),
      );
    } finally {
      await conn.close();
    }
  }

  async close(): Promise<void> {
    if (this.consumed) return;
    this.consumed = true;
    sessionRegistry.unregister(this);
    await stopMaster(this._controlSocket);
    if (this.tempDir) {
      try {
        await fsp.rm(this.tempDir, {recursive: true, force: true});
      } catch {
        // best-effort
      }
    }
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.close();
  }

  detach(): DetachedSession {
    this.assertNotConsumed();
    this.consumed = true;
    sessionRegistry.unregister(this);
    return {controlSocket: this._controlSocket, masterLog: this.masterLog};
  }
}

function toMuxForwardType(type: ForwardType): MuxForwardType {
  return type === 'local' ? MuxForwardType.Local : MuxForwardType.Remote;
}

function toMuxSocket(socket: Socket): MuxSocket {
  if ('path' in socket) {
    return {type: 'unix', path: socket.path};
  }
  return {type: 'tcp', host: socket.host, port: socket.port};
}

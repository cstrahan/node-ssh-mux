import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {Session} from './session.js';
import {ProcessCommandImpl} from './impl/process-impl.js';
import {NativeMuxCommandImpl} from './impl/native-mux-impl.js';
import {KnownHosts} from './types.js';
import {ConnectionError} from './error.js';
import {execFileAsync} from './exec.js';

export class SessionBuilder {
  private _user?: string;
  private _port?: number;
  private _keyfile?: string;
  private _knownHostsCheck: KnownHosts = KnownHosts.Add;
  private _connectTimeout?: number;
  private _serverAliveInterval?: number;
  private _controlDirectory?: string;
  private _configFile?: string;
  private _compression?: boolean;
  private _jumpHosts: string[] = [];
  private _userKnownHostsFile?: string;
  private _sshAuthSock?: string;

  user(user: string): this {
    this._user = user;
    return this;
  }

  port(port: number): this {
    this._port = port;
    return this;
  }

  keyfile(p: string): this {
    this._keyfile = p;
    return this;
  }

  knownHostsCheck(check: KnownHosts): this {
    this._knownHostsCheck = check;
    return this;
  }

  connectTimeout(ms: number): this {
    this._connectTimeout = ms;
    return this;
  }

  serverAliveInterval(ms: number): this {
    this._serverAliveInterval = ms;
    return this;
  }

  controlDirectory(p: string): this {
    this._controlDirectory = p;
    return this;
  }

  configFile(p: string): this {
    this._configFile = p;
    return this;
  }

  compression(enabled: boolean): this {
    this._compression = enabled;
    return this;
  }

  jumpHosts(hosts: string[]): this {
    this._jumpHosts = hosts;
    return this;
  }

  userKnownHostsFile(p: string): this {
    this._userKnownHostsFile = p;
    return this;
  }

  sshAuthSock(p: string): this {
    this._sshAuthSock = p;
    return this;
  }

  async connect(destination: string): Promise<Session> {
    const master = await this.launchMaster(destination);
    return new Session(
      master.socketPath,
      master.tempDir,
      master.logPath,
      master.resolved.destination,
      new ProcessCommandImpl(),
    );
  }

  async connectMux(destination: string): Promise<Session> {
    const master = await this.launchMaster(destination);
    return new Session(
      master.socketPath,
      master.tempDir,
      master.logPath,
      master.resolved.destination,
      new NativeMuxCommandImpl(),
    );
  }

  private async launchMaster(destination: string): Promise<{
    socketPath: string;
    tempDir: string;
    logPath: string;
    resolved: ResolvedDestination;
  }> {
    const resolved = this.resolve(destination);

    const controlDir = this._controlDirectory ?? getDefaultControlDir();
    await fsp.mkdir(controlDir, {recursive: true});
    const tempDir = await fsp.mkdtemp(path.join(controlDir, '.ssh-connection'));
    const socketPath = path.join(tempDir, 'master');
    const logPath = path.join(tempDir, 'log');

    const args = this.buildMasterArgs(socketPath, logPath, resolved);

    try {
      await execFileAsync('ssh', args, {
        stdio: 'ignore',
        env: this._sshAuthSock
          ? {...process.env, SSH_AUTH_SOCK: this._sshAuthSock}
          : undefined,
      });
    } catch (err: unknown) {
      let logContent = '';
      try {
        logContent = (await fsp.readFile(logPath, 'utf-8')).trim();
      } catch {
        // ignore
      }
      try {
        await fsp.rm(tempDir, {recursive: true, force: true});
      } catch {
        // ignore
      }
      const message =
        logContent ||
        (err instanceof Error ? err.message : 'SSH connection failed');
      throw new ConnectionError(message);
    }

    await waitForSocket(socketPath, 30000);

    return {socketPath, tempDir, logPath, resolved};
  }

  private resolve(destination: string): ResolvedDestination {
    let user = this._user;
    let port = this._port;
    let host = destination;

    if (destination.startsWith('ssh://')) {
      host = destination.slice(6);

      const atIdx = host.lastIndexOf('@');
      if (atIdx !== -1) {
        user = host.slice(0, atIdx);
        host = host.slice(atIdx + 1);
      }

      const colonIdx = host.lastIndexOf(':');
      if (colonIdx !== -1) {
        const portStr = host.slice(colonIdx + 1);
        const parsed = parseInt(portStr, 10);
        if (!isNaN(parsed)) {
          port = parsed;
          host = host.slice(0, colonIdx);
        }
      }
    }

    return {destination: host, user, port};
  }

  private buildMasterArgs(
    socketPath: string,
    logPath: string,
    resolved: ResolvedDestination,
  ): string[] {
    const args: string[] = [
      '-E',
      logPath,
      '-S',
      socketPath,
      '-M',
      '-f',
      '-N',
      '-o',
      'ControlPersist=yes',
      '-o',
      'BatchMode=yes',
      '-o',
      knownHostsOption(this._knownHostsCheck),
    ];

    if (this._connectTimeout !== undefined) {
      args.push(
        '-o',
        `ConnectTimeout=${Math.floor(this._connectTimeout / 1000)}`,
      );
    }

    if (this._serverAliveInterval !== undefined) {
      args.push(
        '-o',
        `ServerAliveInterval=${Math.floor(this._serverAliveInterval / 1000)}`,
      );
    }

    if (resolved.port !== undefined) {
      args.push('-p', String(resolved.port));
    }

    if (resolved.user !== undefined) {
      args.push('-l', resolved.user);
    }

    if (this._keyfile !== undefined) {
      args.push('-o', 'IdentitiesOnly=yes');
      args.push('-i', this._keyfile);
    }

    if (this._configFile !== undefined) {
      args.push('-F', this._configFile);
    }

    if (this._compression !== undefined) {
      args.push('-o', `Compression=${this._compression ? 'yes' : 'no'}`);
    }

    if (this._jumpHosts.length > 0) {
      args.push('-J', this._jumpHosts.join(','));
    }

    if (this._userKnownHostsFile !== undefined) {
      args.push('-o', `UserKnownHostsFile=${this._userKnownHostsFile}`);
    }

    args.push(resolved.destination);

    return args;
  }
}

interface ResolvedDestination {
  destination: string;
  user?: string;
  port?: number;
}

function knownHostsOption(check: KnownHosts): string {
  switch (check) {
    case KnownHosts.Strict:
      return 'StrictHostKeyChecking=yes';
    case KnownHosts.Add:
      return 'StrictHostKeyChecking=accept-new';
    case KnownHosts.Accept:
      return 'StrictHostKeyChecking=no';
  }
}

function getDefaultControlDir(): string {
  const xdg = process.env['XDG_STATE_HOME'];
  if (xdg && path.isAbsolute(xdg)) {
    return xdg;
  }
  const home = os.homedir();
  return path.join(home, '.local', 'state');
}

async function waitForSocket(
  socketPath: string,
  timeoutMs: number,
): Promise<void> {
  const start = Date.now();
  const interval = 100;
  while (Date.now() - start < timeoutMs) {
    try {
      const stat = await fsp.stat(socketPath);
      if (stat.isSocket()) {
        return;
      }
    } catch {
      // not yet
    }
    await new Promise(resolve => setTimeout(resolve, interval));
  }
  throw new ConnectionError(
    `Timed out waiting for SSH control socket at ${socketPath}`,
  );
}

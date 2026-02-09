import {shellEscape} from './escape.js';
import {RemoteChild} from './child.js';
import {ProcessCommandImpl} from './impl/process-impl.js';
import type {CommandImpl} from './impl/types.js';
import type {Stdio} from './stdio.js';
import type {ExitStatus, Output} from './types.js';

interface CommandOptions {
  subsystem?: boolean;
}

export class Command {
  private readonly controlSocket: string;
  private readonly destination: string;
  private readonly program: string;
  private readonly argList: string[] = [];
  private readonly options: CommandOptions;
  private readonly impl: CommandImpl;

  private stdinCfg: Stdio | undefined;
  private stdoutCfg: Stdio | undefined;
  private stderrCfg: Stdio | undefined;

  constructor(
    controlSocket: string,
    destination: string,
    program: string,
    options: CommandOptions = {},
    impl?: CommandImpl,
  ) {
    this.controlSocket = controlSocket;
    this.destination = destination;
    this.program = program;
    this.options = options;
    this.impl = impl ?? new ProcessCommandImpl();
  }

  arg(value: string): this {
    this.argList.push(shellEscape(value));
    return this;
  }

  args(values: string[]): this {
    for (const v of values) {
      this.arg(v);
    }
    return this;
  }

  rawArg(value: string): this {
    this.argList.push(value);
    return this;
  }

  rawArgs(values: string[]): this {
    for (const v of values) {
      this.rawArg(v);
    }
    return this;
  }

  stdin(cfg: Stdio): this {
    this.stdinCfg = cfg;
    return this;
  }

  stdout(cfg: Stdio): this {
    this.stdoutCfg = cfg;
    return this;
  }

  stderr(cfg: Stdio): this {
    this.stderrCfg = cfg;
    return this;
  }

  async spawn(): Promise<RemoteChild> {
    const stdinOpt = this.stdinCfg ?? 'inherit';
    const stdoutOpt = this.stdoutCfg ?? 'inherit';
    const stderrOpt = this.stderrCfg ?? 'inherit';

    return this.doSpawn(stdinOpt, stdoutOpt, stderrOpt);
  }

  async output(): Promise<Output> {
    const stdinOpt = this.stdinCfg ?? 'ignore';
    const stdoutOpt = this.stdoutCfg ?? 'pipe';
    const stderrOpt = this.stderrCfg ?? 'pipe';

    const child = await this.doSpawn(stdinOpt, stdoutOpt, stderrOpt);
    return child.waitWithOutput();
  }

  async status(): Promise<ExitStatus> {
    const child = await this.spawn();
    return child.wait();
  }

  private async doSpawn(
    stdinOpt: Stdio,
    stdoutOpt: Stdio,
    stderrOpt: Stdio,
  ): Promise<RemoteChild> {
    const handle = await this.impl.spawn(
      this.controlSocket,
      this.destination,
      this.program,
      this.argList,
      this.options,
      stdinOpt,
      stdoutOpt,
      stderrOpt,
    );
    return new RemoteChild(handle);
  }
}

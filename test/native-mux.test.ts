import {describe, it, expect, beforeAll, afterAll} from 'vitest';
import {SessionBuilder, KnownHosts, type Session} from '../src/index.js';

describe('NativeMuxImpl integration tests', {timeout: 30000}, () => {
  let session: Session;

  beforeAll(async () => {
    const builder = new SessionBuilder();
    builder.knownHostsCheck(KnownHosts.Accept);
    session = await builder.connectMux('localhost');
  });

  afterAll(async () => {
    if (session) {
      await session.close();
    }
  });

  it('connects successfully', () => {
    expect(session).toBeDefined();
    expect(session.controlSocket).toBeTruthy();
  });

  it('check() returns without error', async () => {
    await expect(session.check()).resolves.toBeUndefined();
  });

  it('executes echo command and captures output', async () => {
    const output = await session.command('echo').arg('hello').output();
    expect(output.status.success).toBe(true);
    expect(output.status.code).toBe(0);
    expect(output.stdout.toString().trim()).toBe('hello');
  });

  it('executes shell command', async () => {
    const output = await session.shell('echo $HOME').output();
    expect(output.status.success).toBe(true);
    expect(output.stdout.toString().trim()).toBeTruthy();
  });

  it('captures exit code for failing command', async () => {
    const status = await session.command('false').status();
    expect(status.success).toBe(false);
    expect(status.code).toBe(1);
  });

  it('supports piped stdin/stdout', async () => {
    const child = await session
      .command('cat')
      .stdin('pipe')
      .stdout('pipe')
      .stderr('ignore')
      .spawn();

    expect(child.stdin).not.toBeNull();
    expect(child.stdout).not.toBeNull();

    child.stdin!.write('hello from stdin\n');
    child.stdin!.end();

    const output = await child.waitWithOutput();
    expect(output.stdout.toString()).toBe('hello from stdin\n');
  });

  it('kill() closes session without throwing', async () => {
    const child = await session
      .command('sleep')
      .rawArg('60')
      .stdin('ignore')
      .stdout('ignore')
      .stderr('ignore')
      .spawn();

    expect(() => child.kill()).not.toThrow();
  });
});

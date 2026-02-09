import {describe, it, expect, beforeAll, afterAll} from 'vitest';
import {Session, KnownHosts} from '../src/index.js';

describe('Session integration tests', {timeout: 30000}, () => {
  let session: Session;

  beforeAll(async () => {
    session = await Session.connect('localhost', KnownHosts.Accept);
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

  it('returns exit code 127 for nonexistent command', async () => {
    const output = await session.command('nonexistent-cmd-xyz').output();
    expect(output.status.code).toBe(127);
    expect(output.status.success).toBe(false);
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

  it('supports detach and resume', async () => {
    const session2 = await Session.connect('localhost', KnownHosts.Accept);
    const {controlSocket, masterLog} = session2.detach();

    const resumed = Session.resume(controlSocket, masterLog);
    await expect(resumed.check()).resolves.toBeUndefined();

    const output = await resumed.command('echo').arg('resumed').output();
    expect(output.stdout.toString().trim()).toBe('resumed');

    await resumed.close();
  });
});

import {describe, it, expect} from 'vitest';
import {Command} from '../src/command.js';
import {buildSshArgs} from '../src/impl/process-impl.js';

describe('buildSshArgs', () => {
  const socket = '/tmp/test.sock';
  const dest = 'localhost';

  it('builds basic SSH args', () => {
    const args = buildSshArgs(socket, dest, 'echo', [], {});

    expect(args).toEqual([
      '-S',
      '/tmp/test.sock',
      '-o',
      'BatchMode=yes',
      '-T',
      '-p',
      '9',
      '--',
      'localhost',
      'echo',
    ]);
  });

  it('includes arguments', () => {
    const args = buildSshArgs(
      socket,
      dest,
      'echo',
      ["'hello world'", 'foo'],
      {},
    );

    expect(args).toContain("'hello world'");
    expect(args).toContain('foo');
  });

  it('adds -s flag for subsystem', () => {
    const args = buildSshArgs(socket, dest, 'sftp', [], {subsystem: true});

    expect(args).toContain('-s');
    expect(args.indexOf('-s')).toBeLessThan(args.indexOf('--'));
  });

  it('does not add -s flag for normal commands', () => {
    const args = buildSshArgs(socket, dest, 'echo', [], {});

    expect(args).not.toContain('-s');
  });

  it('places destination and program after --', () => {
    const args = buildSshArgs(socket, dest, 'ls', ['-la'], {});

    const dashDashIdx = args.indexOf('--');
    expect(dashDashIdx).toBeGreaterThan(-1);
    expect(args[dashDashIdx + 1]).toBe('localhost');
    expect(args[dashDashIdx + 2]).toBe('ls');
    expect(args[dashDashIdx + 3]).toBe('-la');
  });

  it('uses discard port 9', () => {
    const args = buildSshArgs(socket, dest, 'echo', [], {});

    const pIdx = args.indexOf('-p');
    expect(pIdx).toBeGreaterThan(-1);
    expect(args[pIdx + 1]).toBe('9');
  });
});

describe('Command', () => {
  const socket = '/tmp/test.sock';
  const dest = 'localhost';

  describe('fluent API', () => {
    it('returns this for chaining', () => {
      const cmd = new Command(socket, dest, 'echo');
      const result = cmd
        .arg('hello')
        .rawArg('world')
        .stdin('pipe')
        .stdout('ignore')
        .stderr('inherit');

      expect(result).toBe(cmd);
    });
  });
});

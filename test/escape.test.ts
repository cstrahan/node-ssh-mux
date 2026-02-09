import {describe, it, expect} from 'vitest';
import {shellEscape} from '../src/escape.js';

describe('shellEscape', () => {
  it('passes through safe strings unchanged', () => {
    expect(
      shellEscape(
        'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_=/,.+',
      ),
    ).toBe(
      'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_=/,.+',
    );
  });

  it('passes through flag-like strings unchanged', () => {
    expect(shellEscape('--aaa=bbb-ccc')).toBe('--aaa=bbb-ccc');
  });

  it('quotes strings with spaces', () => {
    expect(shellEscape('linker=gcc -L/foo -Wl,bar')).toBe(
      "'linker=gcc -L/foo -Wl,bar'",
    );
  });

  it('quotes strings with double quotes', () => {
    expect(shellEscape('--features="default"')).toBe(
      '\'--features="default"\'',
    );
  });

  it('escapes embedded single quotes and exclamation marks', () => {
    // Matches Rust escape.rs: r#"'!\$`\\\n "#  →  r#"''\'''\!'\$`\\\n '"#
    expect(shellEscape("'!\\$`\\\\\\n ")).toBe("''\\'''\\!'\\$`\\\\\\n '");
  });

  it('escapes empty string to empty quotes', () => {
    expect(shellEscape('')).toBe("''");
  });

  it('quotes single space', () => {
    expect(shellEscape(' ')).toBe("' '");
  });

  it('quotes asterisk', () => {
    expect(shellEscape('*')).toBe("'*'");
  });

  it('quotes dollar signs', () => {
    expect(shellEscape('$HOME')).toBe("'$HOME'");
  });

  it('quotes backticks', () => {
    expect(shellEscape('`whoami`')).toBe("'`whoami`'");
  });

  it('escapes single quote inside string', () => {
    expect(shellEscape("it's")).toBe("'it'\\''s'");
  });

  it('escapes exclamation mark', () => {
    expect(shellEscape('hello!')).toBe("'hello'\\!''");
  });

  it('handles paths with spaces', () => {
    expect(shellEscape('/path/to/my file.txt')).toBe("'/path/to/my file.txt'");
  });

  it('passes through simple paths unchanged', () => {
    expect(shellEscape('/usr/bin/env')).toBe('/usr/bin/env');
  });
});

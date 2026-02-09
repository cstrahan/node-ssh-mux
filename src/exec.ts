import {
  execFile,
  type ExecFileOptions,
  type StdioOptions,
} from 'node:child_process';

export interface ExecFileAsyncOptions extends ExecFileOptions {
  stdio?: StdioOptions;
}

/**
 * Promise wrapper around child_process.execFile that accepts the full
 * options including `stdio`, unlike util.promisify(execFile) which drops
 * it from the type definitions.
 */
export function execFileAsync(
  file: string,
  args: string[],
  options?: ExecFileAsyncOptions,
): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(file, args, options as ExecFileOptions, error => {
      if (error) reject(error);
      else resolve();
    });
  });
}

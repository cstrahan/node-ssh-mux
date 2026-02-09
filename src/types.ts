export enum KnownHosts {
  Strict = 'strict',
  Add = 'add',
  Accept = 'accept',
}

export interface Output {
  status: ExitStatus;
  stdout: Buffer;
  stderr: Buffer;
}

export interface ExitStatus {
  code: number | null;
  success: boolean;
}

export type ForwardType = 'local' | 'remote';

export type Socket = {host: string; port: number} | {path: string};

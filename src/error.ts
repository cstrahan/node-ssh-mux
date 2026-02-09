export class SshError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SshError';
  }
}

export class ConnectionError extends SshError {
  constructor(message: string) {
    super(message);
    this.name = 'ConnectionError';
  }
}

export class DisconnectedError extends SshError {
  constructor(message?: string) {
    super(message ?? 'SSH connection disconnected');
    this.name = 'DisconnectedError';
  }
}

export class RemoteProcessError extends SshError {
  constructor(message?: string) {
    super(message ?? 'Remote process terminated with exit code 255');
    this.name = 'RemoteProcessError';
  }
}

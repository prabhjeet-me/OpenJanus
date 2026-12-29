import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import { EnvironmentVariables } from '../../common/environment/environment.validator.js';
import type {
  CertificateDetails,
  EngineSettings,
  EngineStatus,
  NginxTest,
  SettingsCheck,
  Versions,
} from './engine.dto.js';

/**
 * Runs the `openjanus` engine command. The admin UI never edits nginx,
 * WireGuard or certificates itself: it writes desired state (StateService)
 * and asks the engine to apply it. In the container this goes through doas
 * (the API runs unprivileged); arguments are passed without a shell, and
 * anything sensitive (passwords) goes through stdin, never the arguments.
 */
@Injectable()
export class EngineService {
  private readonly _logger = new Logger(EngineService.name);
  private readonly _command: string[];
  /** The status read in progress, shared by callers that ask meanwhile */
  private _status?: Promise<EngineStatus>;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this._command = config
      .get('ENGINE_COMMAND', { infer: true })
      .split(/\s+/)
      .filter(Boolean);
  }

  /** Runs `openjanus <args>` (with `input` on stdin) and returns stdout; engine errors become 502 with its message */
  exec(
    args: string[],
    options: { input?: string; timeoutMs?: number } = {},
  ): Promise<string> {
    const [bin, ...prefix] = this._command;
    return new Promise((resolve, reject) => {
      const child = execFile(
        bin,
        [...prefix, ...args],
        { timeout: options.timeoutMs ?? 120_000, maxBuffer: 16 * 1024 * 1024 },
        (error, stdout, stderr) => {
          // It may have changed something: a status read begun before is out of date
          if (args[0] !== 'status') this._status = undefined;
          if (!error) return resolve(stdout);
          const detail =
            this.lastError(stderr) || error.message || 'engine failed';
          // Never log stdin (passwords); the arguments carry no secrets
          this._logger.error(`openjanus ${args.join(' ')}: ${detail}`);
          reject(new BadGatewayException(detail));
        },
      );
      // It may exit without reading its input (EPIPE): the callback above reports why
      child.stdin?.on('error', () => {});
      child.stdin?.end(options.input ?? '');
    });
  }

  /** Runs a command that prints JSON (anything else is a 502) */
  async json<T>(args: string[], input?: string): Promise<T> {
    const output = await this.exec(args, { input });
    try {
      return JSON.parse(output) as T;
    } catch {
      this._logger.error(`openjanus ${args.join(' ')}: not JSON`);
      throw new BadGatewayException('The engine gave an unreadable answer');
    }
  }

  /**
   * What is running and applied. It takes a while with many sites and pages ask
   * for it more than once at a time (the dashboard does), so those share a run.
   */
  status() {
    if (this._status) return this._status;
    const read = this.json<EngineStatus>(['status']).finally(() => {
      if (this._status === read) this._status = undefined;
    });
    return (this._status = read);
  }

  /** Peers, DNS, cron, certificate links and nginx: after any change of desired state */
  apply() {
    return this.exec(['apply']);
  }

  /** Requests missing certificates in the background (certbot can take a minute) */
  ensureCertificates(force?: string) {
    return this.exec([
      'certs',
      'ensure',
      '--async',
      ...(force ? ['--force', force] : []),
    ]);
  }

  renewCertificates() {
    return this.exec(['certs', 'renew', '--async']);
  }

  certificate(name: string) {
    return this.json<CertificateDetails>(['certs', 'show', name]);
  }

  /** A new certificate now, in the background (applies the key type setting) */
  reissueCertificate(domain: string) {
    return this.exec(['certs', 'reissue', domain, '--async']);
  }

  deleteCertificate(name: string) {
    return this.exec(['certs', 'delete', name]);
  }

  revokeCertificate(name: string) {
    return this.exec(['certs', 'revoke', name], { timeoutMs: 180_000 });
  }

  syncPeers() {
    return this.exec(['peers', 'sync']);
  }

  peerConfig(name: string, format: 'conf' | 'svg') {
    return this.exec([
      'peers',
      'show',
      name,
      ...(format === 'svg' ? ['--svg'] : []),
    ]);
  }

  rotatePeer(name: string) {
    return this.exec(['peers', 'rotate', name]);
  }

  rotateServerKey() {
    return this.exec(['vpn', 'rotate-key']);
  }

  settings() {
    return this.json<EngineSettings>(['settings']);
  }

  /** The engine's own validation of a settings object (it is the one that enforces it) */
  checkSettings(values: Record<string, string>) {
    return this.json<SettingsCheck>(
      ['settings', 'check'],
      JSON.stringify(values),
    );
  }

  /** What a site becomes in nginx, without saving it */
  previewSite(site: object) {
    return this.json<{ conf?: string; error?: string }>(
      ['sites', 'preview'],
      JSON.stringify(site),
    );
  }

  /** SHA-512 crypt hash for basic auth (the password goes through stdin) */
  async hashPassword(password: string) {
    return (await this.exec(['passwd'], { input: `${password}\n` })).trim();
  }

  nginxTest() {
    return this.json<NginxTest>(['nginx', 'test']);
  }

  nginxDump() {
    return this.exec(['nginx', 'dump']);
  }

  nginxFile(origin: string) {
    return this.exec(['nginx', 'show', origin]);
  }

  versions() {
    return this.json<Versions>(['versions']);
  }

  logs(name: string, lines: number) {
    return this.exec(['logs', name, String(lines)]);
  }

  /** Last engine log line (the reason) from stderr, without colours and timestamps */
  private lastError(stderr?: string) {
    const lines = stripVTControlCharacters(stderr ?? '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const line =
      lines.findLast((l) => /\[(ERROR|FATAL)\]/.test(l)) ?? lines.at(-1);
    return line?.replace(/^\[[^\]]+\] \[[A-Z]+\] <[^>]+> /, '');
  }
}

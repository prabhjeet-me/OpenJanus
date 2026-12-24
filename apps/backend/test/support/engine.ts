import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

type Answer = (args: string[], input?: string) => string | Promise<string>;

/**
 * Stands in for the `openjanus` command (container/bin/openjanus): it answers
 * from the same state files, applies everything it finds and changes nothing.
 * Calls are recorded; `on()` replaces an answer.
 */
export class FakeEngine {
  calls: { args: string[]; input?: string }[] = [];
  rawConfig = true;
  vpn = true;
  /** Settings from the environment (locked) */
  env: Record<string, string> = {};
  /** Domains with a certificate, by where they come from */
  domains: { domain: string; source: string; status: string }[] = [];
  /** Why nginx skipped a file, by name */
  skipped: Record<string, string> = {};
  private _answers: [RegExp, Answer][] = [];

  constructor(private readonly _dir: string) {}

  /** Replaces the answer to commands that match, until reset() */
  on(command: RegExp, answer: Answer) {
    this._answers.unshift([command, answer]);
  }

  reset() {
    this.calls = [];
    this.rawConfig = this.vpn = true;
    this.env = {};
    this.domains = [];
    this.skipped = {};
    this._answers = [];
  }

  /** Commands run, as text */
  ran() {
    return this.calls.map((c) => c.args.join(' '));
  }

  async run(args: string[], input?: string): Promise<string> {
    this.calls.push({ args, input });
    const command = args.join(' ');
    for (const [re, answer] of this._answers)
      if (re.test(command)) return answer(args, input);
    if (command === 'status') return JSON.stringify(this.status());
    if (command === 'settings') return JSON.stringify(this.settings());
    if (command === 'settings check') return '{"errors":[]}';
    if (command === 'certs list')
      return JSON.stringify({ domains: this.domains, certificates: [] });
    if (command === 'passwd') return `$6$hash$${input!.trim()}\n`;
    if (command === 'sites preview') return JSON.stringify({ conf: input });
    if (command.startsWith('peers show')) return `[${command}]`;
    if (command.startsWith('certs show')) return `{"name":"${args[2]}"}`;
    if (command === 'nginx test') return '{"ok":true,"output":"fine"}';
    if (command === 'versions') return '{"openjanus":"2.3.0"}';
    return `${command}\n`;
  }

  private read<T>(file: string, fallback: T): T {
    const path = join(this._dir, 'state', file);
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback;
  }

  private status() {
    const file = (source: string, name: string) => ({
      source,
      file: name,
      applied: !this.skipped[name],
      error: this.skipped[name] ?? null,
    });
    const raw = (kind: string) => {
      const dir = join(this._dir, 'state/raw', kind);
      return (existsSync(dir) ? readdirSync(dir) : [])
        .filter((f) => f.endsWith('.conf'))
        .map((f) => file('raw', `raw:${kind}/${f.slice(0, -5)}`));
    };
    const sites = this.read<any[]>('sites.json', []);
    return {
      version: '2.3.0',
      nginx: {
        ok: true,
        files: [
          file('file', 'conf/own.conf'),
          ...sites
            .filter((s) => s.enabled)
            .map((s) => file('ui', `site:${s.id}`)),
          ...(this.rawConfig ? [...raw('conf'), ...raw('stream')] : []),
        ],
      },
      sites: { errors: [] },
      certificates: {
        domains: this.domains.map((d) => ({
          certificate: null,
          not_after: null,
          days_left: null,
          last_error: null,
          ...d,
        })),
        certificates: [],
      },
      vpn: this.vpn
        ? {
            enabled: true,
            peers: [
              {
                name: 'laptop',
                ip: '10.13.13.2',
                enabled: true,
                source: 'env',
              },
              ...this.read<any[]>('peers.json', []).map(
                ({ name, ip, enabled }) => ({
                  name,
                  ip,
                  enabled,
                  source: 'ui',
                }),
              ),
            ],
          }
        : { enabled: false },
      admin: {
        domain: 'Admin.test',
        public: false,
        raw_config: this.rawConfig,
      },
    };
  }

  private settings() {
    const saved = this.read<Record<string, string>>('settings.json', {});
    const defaults = {
      CB_EMAIL: '',
      CB_KEY_TYPE: 'ecdsa',
      LOG_RETENTION_DAYS: '14',
    };
    return {
      settings: Object.entries(defaults).map(([name, value]) => ({
        name,
        value: this.env[name] ?? saved[name] ?? value,
        default: value,
        source: name in this.env ? 'env' : name in saved ? 'ui' : 'default',
        locked: name in this.env,
      })),
      raw_config: this.rawConfig,
    };
  }
}

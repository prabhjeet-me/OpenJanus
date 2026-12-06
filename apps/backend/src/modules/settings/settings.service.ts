import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { EngineService } from '../engine/engine.service.js';
import { StateService } from '../state/state.service.js';

/**
 * nginx, certificate, VPN and log settings (state/settings.json). A setting
 * set in the environment is locked: the engine ignores the file for it. The
 * engine checks every value again before using it (it runs as root).
 */
@Injectable()
export class SettingsService {
  constructor(
    private readonly _state: StateService,
    private readonly _engine: EngineService,
    private readonly _audit: AuditService,
  ) {}

  private get file() {
    return this._state.path('state', 'settings.json');
  }

  /** Effective settings with where each value comes from */
  get() {
    return this._engine.settings();
  }

  /**
   * Saves the editable settings (empty = default) and applies them. The whole
   * file is replaced, so a setting left out goes back to its default.
   */
  async update(values: Record<string, string>) {
    const current = await this._engine.settings();
    const editable = current.settings.filter((s) => !s.locked);
    const next: Record<string, string> = {};
    for (const s of editable) {
      const value = String(values[s.name] ?? '').trim();
      if (value && value !== s.default) next[s.name] = value;
    }
    const unknown = Object.keys(values).filter(
      (k) =>
        !editable.some((s) => s.name === k) &&
        String(values[k] ?? '') !==
          current.settings.find((s) => s.name === k)?.value,
    );
    if (unknown.length)
      throw new BadRequestException(
        `${unknown.join(', ')}: unknown or set by the environment`,
      );

    const check = await this._engine.checkSettings(next);
    // The engine checks a missing VPN_ENDPOINT too (a VPN-only admin UI would be locked out)
    if (check.errors.length)
      throw new BadRequestException(
        check.errors.map((e) => (e.name ? `${e.name}: ${e.error}` : e.error)),
      );

    const changed = editable
      .filter((s) => (next[s.name] ?? s.default) !== s.value)
      .map((s) => s.name);
    await this._state.write(this.file, next);
    await this._engine.apply();
    // A new email / CA / key type: request what is still missing
    if (changed.some((n) => n.startsWith('CB_')))
      await this._engine.ensureCertificates();
    await this._audit.log('settings.updated', null, { changed });
    return this._engine.settings();
  }
}

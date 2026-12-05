import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { EngineService } from '../engine/engine.service.js';

/** Dashboard: services, configuration, certificates and VPN at a glance */
@Controller('status')
export class StatusController {
  constructor(
    private readonly _engine: EngineService,
    private readonly _audit: AuditService,
  ) {}

  @Get()
  status() {
    return this._engine.status();
  }

  /** Re-reads hand-written configs (/etc/openjanus/conf) and reloads nginx */
  @Post('reload')
  @HttpCode(200)
  async reload() {
    await this._engine.apply();
    await this._audit.log('nginx.reloaded', null);
    return this._engine.status();
  }
}

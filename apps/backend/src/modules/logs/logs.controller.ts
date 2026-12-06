import {
  Controller,
  DefaultValuePipe,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Query,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { EngineService } from '../engine/engine.service.js';

const LOGS = ['openjanus', 'nginx', 'certbot'];

/** Recent log lines and the audit trail */
@Controller()
export class LogsController {
  constructor(
    private readonly _engine: EngineService,
    private readonly _audit: AuditService,
  ) {}

  /** openjanus (engine), nginx (errors) or certbot */
  @Get('logs/:name')
  async logs(
    @Param('name') name: string,
    @Query('lines', new DefaultValuePipe(300), ParseIntPipe) lines: number,
  ) {
    if (!LOGS.includes(name)) throw new NotFoundException('Unknown log');
    return {
      name,
      lines: (await this._engine.logs(name, Math.min(Math.max(lines, 1), 2000)))
        .split('\n')
        .filter(Boolean),
    };
  }

  /** Who changed what, newest first */
  @Get('audit')
  audit(
    @Query('limit', new DefaultValuePipe(200), ParseIntPipe) limit: number,
  ) {
    return this._audit.list(Math.min(Math.max(limit, 1), 1000));
  }
}

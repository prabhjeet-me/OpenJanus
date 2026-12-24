import { Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { NginxFileDto } from './system.dto.js';
import { SystemService } from './system.service.js';

/** Versions, updates and the live nginx configuration */
@Controller('system')
export class SystemController {
  constructor(private readonly _system: SystemService) {}

  @Get()
  info() {
    return this._system.info();
  }

  /** nginx -t on the live configuration */
  @Post('nginx/test')
  @HttpCode(200)
  test() {
    return this._system.nginxTest();
  }

  /** Everything nginx loads (nginx -T) */
  @Get('nginx/config')
  dump() {
    return this._system.nginxDump();
  }

  /** One file: builtin/NAME, conf/NAME, stream/NAME, site:ID, raw:conf/NAME, settings, admin-ui, main */
  @Get('nginx/file')
  file(@Query() { origin }: NginxFileDto) {
    return this._system.nginxFile(origin);
  }
}

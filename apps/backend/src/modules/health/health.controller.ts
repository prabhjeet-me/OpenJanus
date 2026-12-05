import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/session.guard.js';

/** Liveness for `openjanus health` (container HEALTHCHECK) */
@Controller('health')
export class HealthController {
  @Public()
  @Get()
  check() {
    return { status: 'ok' };
  }
}

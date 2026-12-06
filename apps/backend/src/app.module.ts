import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ClsModule } from 'nestjs-cls';
import { validate } from './common/environment/environment.validator.js';
import {
  requestIdGenerator,
  requestLoggerSetup,
} from './common/logging/request-logger.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CertificatesModule } from './modules/certificates/certificates.module.js';
import { EngineModule } from './modules/engine/engine.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { LogsModule } from './modules/logs/logs.module.js';
import { PeersModule } from './modules/peers/peers.module.js';
import { RawModule } from './modules/raw/raw.module.js';
import { SettingsModule } from './modules/settings/settings.module.js';
import { SitesModule } from './modules/sites/sites.module.js';
import { StateModule } from './modules/state/state.module.js';
import { StatusModule } from './modules/status/status.module.js';
import { SystemModule } from './modules/system/system.module.js';
import { UsersModule } from './modules/users/users.module.js';

@Module({
  imports: [
    ClsModule.forRoot({
      global: true,
      middleware: {
        mount: true,
        generateId: true,
        idGenerator: requestIdGenerator,
        setup: requestLoggerSetup,
      },
    }),
    ConfigModule.forRoot({ isGlobal: true, validate, envFilePath: '.env' }),
    StateModule,
    EngineModule,
    AuditModule,
    AuthModule,
    UsersModule,
    HealthModule,
    StatusModule,
    SitesModule,
    CertificatesModule,
    PeersModule,
    LogsModule,
    SettingsModule,
    RawModule,
    SystemModule,
  ],
})
export class AppModule {}

import { Module } from '@nestjs/common';
import { QrService } from './qr.service.js';
import { AccountController, AdminsController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  controllers: [AdminsController, AccountController],
  providers: [UsersService, QrService],
  exports: [UsersService, QrService],
})
export class UsersModule {}

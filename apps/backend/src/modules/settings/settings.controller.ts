import { Body, Controller, Get, Put } from '@nestjs/common';
import { UpdateSettingsDto } from './settings.dto.js';
import { SettingsService } from './settings.service.js';

/** nginx, certificate, VPN and log settings (environment values are locked) */
@Controller('settings')
export class SettingsController {
  constructor(private readonly _settings: SettingsService) {}

  @Get()
  get() {
    return this._settings.get();
  }

  @Put()
  update(@Body() dto: UpdateSettingsDto) {
    return this._settings.update(dto.values);
  }
}

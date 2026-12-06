import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Put,
} from '@nestjs/common';
import { RawFileDto, RawParamsDto } from './raw.dto.js';
import { RawService } from './raw.service.js';

/** Raw nginx files (only with ADMIN_RAW_CONFIG=true) */
@Controller('raw')
export class RawController {
  constructor(private readonly _raw: RawService) {}

  @Get()
  list() {
    return this._raw.list();
  }

  @Put(':kind/:name')
  save(@Param() params: RawParamsDto, @Body() dto: RawFileDto) {
    return this._raw.save(params.kind, params.name, dto.content);
  }

  @Delete(':kind/:name')
  @HttpCode(204)
  remove(@Param() params: RawParamsDto) {
    return this._raw.remove(params.kind, params.name);
  }
}

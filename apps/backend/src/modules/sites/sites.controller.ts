import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { SiteDto, ToggleSiteDto } from './sites.dto.js';
import { SitesService } from './sites.service.js';

/** Sites (reverse proxies, static sites, redirects, TCP/UDP streams) managed in the admin UI */
@Controller('sites')
export class SitesController {
  constructor(private readonly _sites: SitesService) {}

  /** Admin UI sites with their live state, plus hand-written files (read-only) */
  @Get()
  list() {
    return this._sites.list();
  }

  @Post()
  create(@Body() dto: SiteDto) {
    return this._sites.create(dto);
  }

  /** The nginx configuration a site would become (nothing is saved); `id` names an existing site */
  @Post('preview')
  @HttpCode(200)
  preview(@Body() dto: SiteDto, @Query('id') id?: string) {
    return this._sites.preview(dto, id);
  }

  /** The nginx configuration of a saved site */
  @Get(':id/config')
  config(@Param('id') id: string) {
    return this._sites.config(id);
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() dto: SiteDto) {
    return this._sites.update(id, dto);
  }

  @Patch(':id')
  toggle(@Param('id') id: string, @Body() dto: ToggleSiteDto) {
    return this._sites.setEnabled(id, dto.enabled);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id') id: string) {
    return this._sites.remove(id);
  }
}

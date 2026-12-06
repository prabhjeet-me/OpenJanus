import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { CreatePeerDto, UpdatePeerDto } from './peers.dto.js';
import { PeersService } from './peers.service.js';

/** WireGuard peers */
@Controller('peers')
export class PeersController {
  constructor(private readonly _peers: PeersService) {}

  /** VPN settings and every peer with its live state */
  @Get()
  vpn() {
    return this._peers.vpn();
  }

  @Post()
  create(@Body() dto: CreatePeerDto) {
    return this._peers.create(dto);
  }

  /** New server keys (every client must import its config again) */
  @Post('rotate-server-key')
  @HttpCode(200)
  rotateServerKey() {
    return this._peers.rotateServerKey();
  }

  /** New keys for one peer */
  @Post(':name/rotate')
  @HttpCode(200)
  rotate(@Param('name') name: string) {
    return this._peers.rotate(name);
  }

  @Patch(':name')
  update(@Param('name') name: string, @Body() dto: UpdatePeerDto) {
    return this._peers.update(name, dto);
  }

  @Delete(':name')
  @HttpCode(204)
  remove(@Param('name') name: string) {
    return this._peers.remove(name);
  }

  /** Client configuration and QR code (audited: it contains the peer's private key) */
  @Get(':name/config')
  config(@Param('name') name: string) {
    return this._peers.config(name);
  }
}

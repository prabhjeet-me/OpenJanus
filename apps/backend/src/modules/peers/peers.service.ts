import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { PeerStatus, VpnStatus } from '../engine/engine.dto.js';
import { EngineService } from '../engine/engine.service.js';
import { StateService } from '../state/state.service.js';
import {
  CreatePeerDto,
  PEER_NAME_RE,
  UiPeer,
  UpdatePeerDto,
} from './peers.dto.js';

/**
 * VPN peers. WG_PEERS peers are read-only here; peers added in the UI live in
 * state/peers.json. Every change is applied live by `openjanus peers sync`
 * (a removed peer is revoked at once).
 */
@Injectable()
export class PeersService {
  constructor(
    private readonly _state: StateService,
    private readonly _engine: EngineService,
    private readonly _audit: AuditService,
  ) {}

  private get file() {
    return this._state.path('state', 'peers.json');
  }

  /** VPN status with every peer (handshake, traffic, note) */
  async vpn(): Promise<VpnStatus> {
    const status = await this._engine.status();
    if (!status.vpn.enabled)
      throw new BadRequestException(
        'The VPN is off: set its endpoint in Configuration (or VPN_ENDPOINT)',
      );
    const notes = new Map(
      (await this._state.read<UiPeer[]>(this.file, [])).map((p) => [
        p.name,
        p.note ?? null,
      ]),
    );
    return {
      ...status.vpn,
      peers: status.vpn.peers.map((p) => ({
        ...p,
        note: notes.get(p.name) ?? null,
      })),
    };
  }

  /** New keys for one peer: its current config stops working (audited) */
  async rotate(name: string) {
    if (!PEER_NAME_RE.test(name)) throw new NotFoundException('Peer not found');
    await this.find(name);
    await this._engine.rotatePeer(name);
    await this._audit.log('peer.keys_rotated', name);
    return this.find(name);
  }

  /** New server keys: every client must import its config again (audited) */
  async rotateServerKey() {
    await this.vpn();
    await this._engine.rotateServerKey();
    await this._audit.log('vpn.server_key_rotated', null);
    return this.vpn();
  }

  async create(dto: CreatePeerDto): Promise<PeerStatus> {
    const all = (await this.vpn()).peers;
    const peer = await this._state.update<UiPeer[], UiPeer>(
      this.file,
      [],
      (peers) => {
        if (
          all.some((p) => p.name === dto.name) ||
          peers.some((p) => p.name === dto.name)
        ) {
          throw new ConflictException(
            `A peer named ${dto.name} already exists`,
          );
        }
        const used = new Set([
          ...all.map((p) => p.ip),
          ...peers.map((p) => p.ip),
        ]);
        const ip = dto.ip ?? this.nextFreeIp(used);
        if (used.has(ip)) throw new ConflictException(`${ip} is already used`);
        const created: UiPeer = {
          name: dto.name,
          ip,
          enabled: true,
          note: dto.note?.trim() || undefined,
          created_at: new Date().toISOString(),
        };
        return [[...peers, created], created];
      },
    );
    await this._audit.log('peer.created', peer.name, { ip: peer.ip });
    await this._engine.syncPeers();
    return this.find(peer.name);
  }

  async update(name: string, dto: UpdatePeerDto): Promise<PeerStatus> {
    const all = (await this.vpn()).peers;
    if (all.find((p) => p.name === name)?.source === 'env')
      throw this.envPeer(name);
    const peer = await this._state.update<UiPeer[], UiPeer>(
      this.file,
      [],
      (peers) => {
        const current = peers.find((p) => p.name === name);
        if (!current) throw new NotFoundException('Peer not found');
        // `peers` too: another request may have taken the address since `all` was read
        if (
          dto.ip &&
          [...all, ...peers].some((p) => p.name !== name && p.ip === dto.ip)
        )
          throw new ConflictException(`${dto.ip} is already used`);
        const updated = {
          ...current,
          ip: dto.ip ?? current.ip,
          enabled: dto.enabled ?? current.enabled,
          note:
            dto.note === undefined
              ? current.note
              : dto.note?.trim() || undefined,
        };
        return [peers.map((p) => (p.name === name ? updated : p)), updated];
      },
    );
    await this._audit.log('peer.updated', name, {
      ip: peer.ip,
      enabled: peer.enabled,
    });
    await this._engine.syncPeers();
    return this.find(name);
  }

  /** Revokes a UI peer (its keys are deleted) */
  async remove(name: string) {
    const all = (await this.vpn()).peers;
    if (all.find((p) => p.name === name)?.source === 'env')
      throw this.envPeer(name);
    await this._state.update<UiPeer[], void>(this.file, [], (peers) => {
      if (!peers.some((p) => p.name === name))
        throw new NotFoundException('Peer not found');
      return [peers.filter((p) => p.name !== name), undefined];
    });
    await this._audit.log('peer.revoked', name);
    await this._engine.syncPeers();
  }

  /** Client configuration (contains the peer's private key) and its QR code */
  async config(name: string) {
    if (!PEER_NAME_RE.test(name)) throw new NotFoundException('Peer not found');
    await this.find(name);
    const [conf, svg] = await Promise.all([
      this._engine.peerConfig(name, 'conf'),
      this._engine.peerConfig(name, 'svg'),
    ]);
    await this._audit.log('peer.config_viewed', name);
    return { name, conf, qr_svg: svg };
  }

  private async find(name: string) {
    const peer = (await this.vpn()).peers.find((p) => p.name === name);
    if (!peer) throw new NotFoundException('Peer not found');
    return peer;
  }

  /** Lowest free address from 10.13.13.2 */
  private nextFreeIp(used: Set<string>) {
    for (let i = 2; i <= 254; i++) {
      if (!used.has(`10.13.13.${i}`)) return `10.13.13.${i}`;
    }
    throw new ConflictException(
      'No free VPN addresses left (10.13.13.2 - 254)',
    );
  }

  private envPeer(name: string) {
    return new ConflictException(
      `${name} comes from WG_PEERS: change it there and restart the container`,
    );
  }
}

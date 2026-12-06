import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export const PEER_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$/;
export const PEER_IP_RE =
  /^10\.13\.13\.(25[0-4]|2[0-4]\d|1\d\d|[1-9]\d|[2-9])$/;

/** A peer added in the admin UI (state/peers.json) */
export interface UiPeer {
  name: string;
  ip: string;
  enabled: boolean;
  /** What the device is (shown in the admin UI only) */
  note?: string;
  created_at: string;
}

export class CreatePeerDto {
  @Matches(PEER_NAME_RE, {
    message:
      'name: letters, digits, . _ - (up to 32), starting with a letter or digit',
  })
  name: string;

  /** Optional: the next free address is used */
  @IsOptional()
  @Matches(PEER_IP_RE, {
    message: 'ip must be between 10.13.13.2 and 10.13.13.254',
  })
  ip?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}

export class UpdatePeerDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @Matches(PEER_IP_RE, {
    message: 'ip must be between 10.13.13.2 and 10.13.13.254',
  })
  ip?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}

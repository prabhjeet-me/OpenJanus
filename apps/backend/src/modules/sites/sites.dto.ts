import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  NotEquals,
  Validate,
  ValidateIf,
  ValidateNested,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

// Same patterns as container/lib/site.jq (the engine checks again before nginx sees anything)
export const DOMAIN_RE =
  /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/;
export const UPSTREAM_RE =
  /^https?:\/\/[A-Za-z0-9]([A-Za-z0-9.-]{0,252})(:[0-9]{1,5})?$/;
export const REDIRECT_RE =
  /^https?:\/\/[A-Za-z0-9]([A-Za-z0-9.-]{0,252})(:[0-9]{1,5})?(\/[A-Za-z0-9._~/%&=+-]*)?$/;
export const HOSTPORT_RE = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,252}):[0-9]{1,5}$/;
export const CIDR_RE =
  /^([0-9]{1,3}(\.[0-9]{1,3}){3}|[0-9a-fA-F:]{2,39})(\/[0-9]{1,3})?$/;
export const SIZE_RE = /^[0-9]{1,5}[kmgKMG]?$/;
export const HEADER_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;
/** Printable ASCII without " \ $ (written inside double quotes in nginx) */
export const HEADER_VALUE_RE = /^[ !#%-[\]-~]{1,2048}$/;
export const HIDE_HEADER_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}\*?$/;
export const PATH_RE = /^\/[A-Za-z0-9._~/-]{0,200}$/;
export const FOLDER_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const USER_RE = /^[A-Za-z0-9._-]{1,64}$/;
/** Headers nginx manages itself (site.jq refuses them too) */
export const RESERVED_HEADERS = [
  'content-length',
  'transfer-encoding',
  'connection',
  'upgrade',
  'keep-alive',
  'te',
  'trailer',
];

export const SITE_TYPES = ['proxy', 'redirect', 'static', 'stream'] as const;
export const ACCESS = ['public', 'vpn', 'allowlist'] as const;
export type SiteType = (typeof SITE_TYPES)[number];
export type Access = (typeof ACCESS)[number];

export interface Header {
  name: string;
  value: string;
}

/** An extra path sent to another app: /api -> http://api:8080 */
export interface Route {
  path: string;
  upstream: string;
  /** Send /api/users as /users */
  strip_path: boolean;
  websocket: boolean;
  /** Reachable by everyone even when the site is VPN-only or allowlisted (blocked IPs and the password still apply) */
  public: boolean;
}

/** A site managed in the admin UI (state/sites.json, rendered by the engine) */
export interface Site {
  id: string;
  type: SiteType;
  /** proxy / redirect / static */
  domain?: string;
  /** Other domains that redirect to `domain` (www.example.com) */
  aliases?: string[];
  /** proxy: http(s)://host[:port]; stream: host:port */
  upstream?: string;
  redirect_to?: string;
  redirect_code?: 301 | 302 | 307 | 308;
  preserve_path?: boolean;
  /** static: folder under /srv/www */
  root?: string;
  spa?: boolean;
  autoindex?: boolean;
  listen_port?: number;
  protocol?: 'tcp' | 'udp';
  access: Access;
  allow?: string[];
  /** Blocked IPs / ranges (any access mode) */
  deny?: string[];
  websocket?: boolean;
  /** proxy: read / send timeout in seconds */
  timeout?: number | null;
  /** proxy: send the upstream's host name instead of the visitor's */
  upstream_host?: boolean;
  request_headers?: Header[];
  routes?: Route[];
  /** proxy: replace the app's own 5xx pages */
  intercept_errors?: boolean;
  strict_headers?: boolean;
  error_pages?: boolean;
  hsts_preload?: boolean;
  no_cache?: boolean;
  /** Response headers (they replace the app's) */
  headers?: Header[];
  /** Response headers removed (a trailing * matches a prefix) */
  hide_headers?: string[];
  /** null = global limit, 0 = off, else requests per second */
  rate_limit?: number | null;
  /** Password protection; hashes from `openjanus passwd` */
  basic_auth?: { users: { username: string; hash: string }[] } | null;
  max_body_size?: string;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

/** proxy: http(s)://host[:port]; stream: host:port */
@ValidatorConstraint({ name: 'upstream' })
class UpstreamRule implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments) {
    const re =
      (args.object as SiteDto).type === 'stream' ? HOSTPORT_RE : UPSTREAM_RE;
    return typeof value === 'string' && value.length <= 300 && re.test(value);
  }

  defaultMessage(args: ValidationArguments) {
    return (args.object as SiteDto).type === 'stream'
      ? 'upstream must be host:port'
      : 'upstream must be http(s)://host[:port], without a path';
  }
}

/** Header names nginx manages itself can't be set */
@ValidatorConstraint({ name: 'notReserved' })
class NotReservedHeader implements ValidatorConstraintInterface {
  validate(value: unknown) {
    return (
      typeof value === 'string' &&
      !RESERVED_HEADERS.includes(value.toLowerCase())
    );
  }

  defaultMessage() {
    return `${RESERVED_HEADERS.join(', ')} can't be set`;
  }
}

const lower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const lowerAll = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? value.map((v) => (typeof v === 'string' ? v.trim().toLowerCase() : v))
    : value;

export class HeaderDto {
  @Transform(trim)
  @Matches(HEADER_NAME_RE, {
    message: 'header names are letters, digits and -',
  })
  @Validate(NotReservedHeader)
  name: string;

  @Transform(trim)
  @Matches(HEADER_VALUE_RE, {
    message: 'header values are printable text without " \\ or $',
  })
  value: string;
}

export class RouteDto {
  @Transform(trim)
  @Matches(PATH_RE, { message: 'route paths look like /api' })
  @NotEquals('/', { message: 'the / path is the site itself' })
  path: string;

  @Transform(trim)
  @Matches(UPSTREAM_RE, {
    message: 'route upstreams are http(s)://host[:port], without a path',
  })
  upstream: string;

  @IsOptional()
  @IsBoolean()
  strip_path?: boolean;

  @IsOptional()
  @IsBoolean()
  websocket?: boolean;

  @IsOptional()
  @IsBoolean()
  public?: boolean;
}

export class AuthUserDto {
  @Transform(trim)
  @Matches(USER_RE, {
    message: 'user names are letters, digits, . _ - (up to 64)',
  })
  username: string;

  /** Empty when editing keeps the current password */
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/^[^\n\r]*$/, { message: 'passwords are one line' })
  password?: string;
}

export class BasicAuthDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AuthUserDto)
  users: AuthUserDto[];
}

export class SiteDto {
  @IsIn(SITE_TYPES)
  type: SiteType;

  @ValidateIf((o: SiteDto) => o.type !== 'stream')
  @Transform(lower)
  @Matches(DOMAIN_RE, {
    message:
      'domain must be a host name like app.example.com (no wildcard, port or path)',
  })
  @MaxLength(253)
  domain?: string;

  @IsOptional()
  @Transform(lowerAll)
  @IsArray()
  @ArrayMaxSize(20)
  @Matches(DOMAIN_RE, {
    each: true,
    message: 'aliases must be host names like www.example.com',
  })
  aliases?: string[];

  @ValidateIf((o: SiteDto) => o.type === 'proxy' || o.type === 'stream')
  @Transform(trim)
  @Validate(UpstreamRule)
  upstream?: string;

  @ValidateIf((o: SiteDto) => o.type === 'redirect')
  @Transform(trim)
  @Matches(REDIRECT_RE, {
    message: 'redirect_to must be an http(s) URL (no $ or quotes)',
  })
  redirect_to?: string;

  @IsOptional()
  @IsIn([301, 302, 307, 308])
  redirect_code?: 301 | 302 | 307 | 308;

  @IsOptional()
  @IsBoolean()
  preserve_path?: boolean;

  @ValidateIf((o: SiteDto) => o.type === 'static')
  @Transform(trim)
  @Matches(FOLDER_RE, {
    message:
      'folder must be a folder name under /srv/www (letters, digits, . _ -)',
  })
  root?: string;

  @IsOptional()
  @IsBoolean()
  spa?: boolean;

  @IsOptional()
  @IsBoolean()
  autoindex?: boolean;

  @ValidateIf((o: SiteDto) => o.type === 'stream')
  @IsInt()
  @Min(1)
  @Max(65535)
  listen_port?: number;

  @IsOptional()
  @IsIn(['tcp', 'udp'])
  protocol?: 'tcp' | 'udp';

  @IsIn(ACCESS)
  access: Access;

  @ValidateIf((o: SiteDto) => o.access === 'allowlist')
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @Matches(CIDR_RE, {
    each: true,
    message: 'allow entries must be IPs or CIDR ranges',
  })
  allow?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @Matches(CIDR_RE, {
    each: true,
    message: 'blocked entries must be IPs or CIDR ranges',
  })
  deny?: string[];

  @IsOptional()
  @IsBoolean()
  websocket?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(86400)
  timeout?: number | null;

  @IsOptional()
  @IsBoolean()
  upstream_host?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => HeaderDto)
  request_headers?: HeaderDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => RouteDto)
  routes?: RouteDto[];

  @IsOptional()
  @IsBoolean()
  intercept_errors?: boolean;

  @IsOptional()
  @IsBoolean()
  strict_headers?: boolean;

  @IsOptional()
  @IsBoolean()
  error_pages?: boolean;

  @IsOptional()
  @IsBoolean()
  hsts_preload?: boolean;

  @IsOptional()
  @IsBoolean()
  no_cache?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => HeaderDto)
  headers?: HeaderDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @Matches(HIDE_HEADER_RE, {
    each: true,
    message: 'hidden headers are names (a trailing * matches a prefix)',
  })
  hide_headers?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  rate_limit?: number | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => BasicAuthDto)
  basic_auth?: BasicAuthDto | null;

  @IsOptional()
  @Matches(SIZE_RE, { message: 'max_body_size must look like 10m' })
  max_body_size?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class ToggleSiteDto {
  @IsBoolean()
  enabled: boolean;
}

/** A site as the API returns it: its settings and what the engine made of it (no password hashes) */
export interface SiteView extends Omit<Site, 'basic_auth'> {
  basic_auth: { users: { username: string }[] } | null;
  /** applied = live; skipped = nginx refused it (see error); pending = certificate not issued yet; disabled */
  state: 'applied' | 'skipped' | 'pending' | 'invalid' | 'disabled';
  error: string | null;
  certificate: {
    status: string;
    not_after: string | null;
    last_error: string | null;
  } | null;
}

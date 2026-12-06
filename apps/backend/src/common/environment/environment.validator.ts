import { plainToInstance, Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  validateSync,
} from 'class-validator';

export enum Environment {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

/** Reads the raw value: implicit conversion would turn "false" into true */
const toBool = ({ obj, key }: { obj: Record<string, unknown>; key: string }) =>
  obj[key] === true ||
  (typeof obj[key] === 'string' && /^(1|true|yes|on)$/i.test(obj[key]));

/** "a, b" -> ['a', 'b'] (empty entries dropped) */
const toList = ({ value }: { value: unknown }) =>
  typeof value === 'string'
    ? value
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean)
    : (value ?? []);

/**
 * Admin API settings. In the container they come from the OpenJanus
 * environment (same variables as the engine); in development from .env.
 */
export class EnvironmentVariables {
  @IsEnum(Environment)
  NODE_ENV: Environment = Environment.Production;

  /** Bound to localhost only: nginx is the only client */
  @IsString()
  ADMIN_HOST: string = '127.0.0.1';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  ADMIN_PORT: number = 8090;

  /** Domain the admin UI is served on (OIDC redirect URL) */
  @IsOptional()
  @IsString()
  ADMIN_DOMAIN?: string;

  /** /var/lib/openjanus: state/ (sites, peers) and admin/ (accounts, audit) live here */
  @IsString()
  OJ_VAR_DIR: string = '/var/lib/openjanus';

  /** How to run the engine; split on spaces. Development: docker exec into the lab */
  @IsString()
  ENGINE_COMMAND: string = 'doas -n /usr/local/bin/openjanus';

  /** Session cookie lifetime */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(720)
  ADMIN_SESSION_HOURS: number = 12;

  /** Secure cookies (HTTPS only); off for the local dev server on http://localhost */
  @Transform(
    ({ obj }) =>
      obj.ADMIN_COOKIE_SECURE === undefined ||
      toBool({ obj, key: 'ADMIN_COOKIE_SECURE' }),
  )
  @IsBoolean()
  ADMIN_COOKIE_SECURE: boolean = true;

  /** Ask Docker Hub (public tag list) whether a newer OpenJanus image exists */
  @Transform(
    ({ obj }) =>
      obj.ADMIN_UPDATE_CHECK === undefined ||
      toBool({ obj, key: 'ADMIN_UPDATE_CHECK' }),
  )
  @IsBoolean()
  ADMIN_UPDATE_CHECK: boolean = true;

  // ---- Single sign-on (optional)
  @IsOptional()
  @IsUrl({
    require_tld: false,
    require_protocol: true,
    protocols: ['http', 'https'],
  })
  ADMIN_OIDC_ISSUER?: string;

  @IsOptional()
  @IsString()
  ADMIN_OIDC_CLIENT_ID?: string;

  @IsOptional()
  @IsString()
  ADMIN_OIDC_CLIENT_SECRET?: string;

  /** Sign-in button label */
  @IsString()
  ADMIN_OIDC_NAME: string = 'Single sign-on';

  /** Emails or usernames allowed in (any of them) */
  @Transform(toList)
  @IsString({ each: true })
  ADMIN_OIDC_ALLOWED: string[] = [];

  /** A role or group that grants access (realm / client roles, groups, roles claims) */
  @IsOptional()
  @Matches(/^[\w .:/-]{1,100}$/)
  ADMIN_OIDC_ROLE?: string;
}

/**
 * Validates and types the environment at startup; the service refuses to
 * boot with missing or malformed settings.
 */
export const validate = (config: Record<string, unknown>) => {
  const cleaned = Object.fromEntries(
    Object.entries(config).filter(([, v]) => v !== ''),
  );
  const validated = plainToInstance(EnvironmentVariables, cleaned, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(validated, { skipMissingProperties: false });
  if (errors.length)
    throw new Error(`Environment validation failed:\n${errors.toString()}`);
  return validated;
};

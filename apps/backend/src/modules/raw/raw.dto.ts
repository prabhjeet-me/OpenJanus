import { IsIn, IsString, Matches, MaxLength } from 'class-validator';

/** Same as RAW_NAME_RE in container/lib/nginx.sh */
export const RAW_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
export const RAW_KINDS = ['conf', 'stream'] as const;
export type RawKind = (typeof RAW_KINDS)[number];

/** conf = http context (server blocks), stream = TCP/UDP */
export class RawParamsDto {
  @IsIn(RAW_KINDS)
  kind: RawKind;

  @Matches(RAW_NAME_RE, {
    message: 'names are lowercase letters, digits, _ and - (up to 48)',
  })
  name: string;
}

export class RawFileDto {
  @IsString()
  @MaxLength(65536)
  content: string;
}

/** A raw file with what nginx made of it */
export interface RawFileView {
  kind: RawKind;
  name: string;
  content: string;
  applied: boolean;
  error: string | null;
}

import { IsString, Matches, MaxLength } from 'class-validator';

export class NginxFileDto {
  /** The engine checks what it names; a NUL can't be passed to a command */
  @IsString()
  @MaxLength(300)
  @Matches(/^\P{Cc}+$/u, { message: 'origin is required' })
  origin: string;
}

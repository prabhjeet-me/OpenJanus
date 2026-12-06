import {
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';

export class LoginDto {
  @IsString()
  @MaxLength(64)
  username: string;

  @IsString()
  @MaxLength(256)
  password: string;

  /** 2-step code, when the account has an authenticator */
  @IsOptional()
  @Matches(/^\d{6}$/, { message: 'code must be 6 digits' })
  code?: string;
}

export class SetupDto {
  @IsString()
  @Length(8, 128)
  token: string;

  @IsString()
  @MaxLength(32)
  username: string;

  @IsString()
  @Length(12, 256)
  password: string;
}

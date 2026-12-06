import { IsString, Length, Matches, MaxLength } from 'class-validator';

export class CreateAdminDto {
  @Matches(/^[a-z0-9][a-z0-9._-]{2,31}$/, {
    message: 'username: 3-32 lowercase letters, digits, . _ -',
  })
  username: string;

  @IsString()
  @Length(12, 256)
  password: string;
}

export class ChangePasswordDto {
  @IsString()
  @MaxLength(256)
  current: string;

  @IsString()
  @Length(12, 256)
  password: string;
}

export class TotpCodeDto {
  @Matches(/^\d{6}$/, { message: 'code must be 6 digits' })
  code: string;
}

export class PasswordConfirmDto {
  @IsString()
  @MaxLength(256)
  password: string;
}

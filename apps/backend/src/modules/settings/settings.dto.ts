import { IsObject } from 'class-validator';

/** Settings the admin UI may change (names as the environment variables); the engine validates the values */
export class UpdateSettingsDto {
  @IsObject()
  values: Record<string, string>;
}

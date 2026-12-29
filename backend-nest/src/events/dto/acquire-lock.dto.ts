import { IsBoolean, IsOptional } from 'class-validator';

export class AcquireLockDto {
  @IsOptional()
  @IsBoolean()
  takeover?: boolean;
}

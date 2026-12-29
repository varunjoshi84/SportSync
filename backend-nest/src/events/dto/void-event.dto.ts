import { IsNotEmpty, IsString, MinLength } from 'class-validator';

export class VoidEventDto {
  @IsString()
  @IsNotEmpty({ message: 'Void reason is required' })
  @MinLength(3, { message: 'Void reason must be at least 3 characters' })
  reason: string;
}

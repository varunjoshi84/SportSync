import {
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';

export class CreateEventDto {
  @IsInt()
  @Min(1)
  period: number = 1;

  @IsString()
  @IsNotEmpty()
  type: string;

  @IsObject()
  payload: Record<string, unknown>;

  @IsOptional()
  @IsUUID()
  client_event_id?: string;
}

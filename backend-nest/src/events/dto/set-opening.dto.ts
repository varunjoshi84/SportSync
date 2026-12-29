import { IsEnum, IsInt, IsOptional, IsUUID, Min } from 'class-validator';
import { TeamSide } from '../../database/entities/match-squad.entity';

export class SetOpeningDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  innings_number?: number;

  @IsOptional()
  @IsEnum(TeamSide)
  batting_side?: TeamSide;

  @IsInt()
  @Min(1)
  striker_id: number;

  @IsInt()
  @Min(1)
  non_striker_id: number;

  @IsInt()
  @Min(1)
  bowler_id: number;

  @IsOptional()
  @IsUUID()
  client_event_id?: string;
}

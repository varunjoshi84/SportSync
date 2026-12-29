import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  Min,
  ValidateNested,
} from 'class-validator';
import { TeamSide } from '../../database/entities/match-squad.entity';

export class PlayingXiPlayerDto {
  @IsInt()
  @Min(1)
  player_id: number;

  @IsOptional()
  @IsBoolean()
  is_playing_xi?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  batting_order?: number;

  @IsOptional()
  @IsBoolean()
  is_captain?: boolean;

  @IsOptional()
  @IsBoolean()
  is_wicketkeeper?: boolean;
}

export class SetPlayingXiDto {
  @IsEnum(TeamSide)
  side: TeamSide;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PlayingXiPlayerDto)
  players: PlayingXiPlayerDto[];
}

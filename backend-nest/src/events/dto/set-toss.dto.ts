import { IsEnum } from 'class-validator';
import { TeamSide } from '../../database/entities/match-squad.entity';
import { TossDecision } from '../../database/entities/match-toss.entity';

export class SetTossDto {
  @IsEnum(TeamSide)
  won_by_side: TeamSide;

  @IsEnum(TossDecision)
  decision: TossDecision;
}

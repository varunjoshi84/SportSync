import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  OneToOne,
  JoinColumn,
} from 'typeorm';
import { Match } from './match.entity';
import { TeamSide } from './match-squad.entity';

export enum TossDecision {
  BAT = 'bat',
  BOWL = 'bowl',
  KICKOFF = 'kickoff',
  SIDE = 'side',
}

@Entity('match_toss')
export class MatchToss {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'match_id', unique: true })
  match_id: number;

  @OneToOne(() => Match, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'match_id' })
  match: Match;

  @Column({
    type: 'enum',
    enum: TeamSide,
  })
  won_by_side: TeamSide;

  @Column({
    type: 'enum',
    enum: TossDecision,
  })
  decision: TossDecision;

  @CreateDateColumn({ type: 'timestamp' })
  created_at: Date;
}

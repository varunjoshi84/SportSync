import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { Match } from './match.entity';

export enum MatchOfficialRole {
  UMPIRE = 'umpire',
  THIRD_UMPIRE = 'third_umpire',
  REFEREE = 'referee',
  ASSISTANT_REFEREE = 'assistant_referee',
  FOURTH_OFFICIAL = 'fourth_official',
  VAR = 'var',
}

@Entity('match_officials')
export class MatchOfficial {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'match_id' })
  match_id: number;

  @ManyToOne(() => Match, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'match_id' })
  match: Match;

  @Column({ length: 100 })
  name: string;

  @Column({
    type: 'enum',
    enum: MatchOfficialRole,
  })
  role: MatchOfficialRole;

  @CreateDateColumn({ type: 'timestamp' })
  created_at: Date;
}

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
} from 'typeorm';
import { Match } from './match.entity';
import { TeamSide } from './match-squad.entity';

@Entity('innings')
@Unique(['match_id', 'innings_number'])
export class Innings {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'match_id' })
  match_id: number;

  @ManyToOne(() => Match, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'match_id' })
  match: Match;

  @Column({ type: 'int' })
  innings_number: number;

  @Column({
    type: 'enum',
    enum: TeamSide,
  })
  batting_side: TeamSide;

  @Column({
    type: 'enum',
    enum: TeamSide,
  })
  bowling_side: TeamSide;

  @Column({ type: 'int', nullable: true })
  target: number | null;

  @Column({ type: 'int', nullable: true })
  overs_limit: number | null;

  @Column({ type: 'boolean', default: false })
  is_completed: boolean;

  @Column({ type: 'boolean', default: false })
  declared: boolean;

  @CreateDateColumn({ type: 'timestamp' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamp' })
  updated_at: Date;
}

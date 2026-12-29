import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Match } from './match.entity';
import { User } from './user.entity';

@Entity('match_events')
@Index(['match_id', 'seq'], { unique: true })
@Index(['match_id', 'voided_at'])
export class MatchEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'match_id', type: 'int' })
  match_id: number;

  @ManyToOne(() => Match, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'match_id' })
  match: Match;

  @Column({ type: 'int', default: 1 })
  period: number;

  @Column({ type: 'int' })
  seq: number;

  @Column({ type: 'uuid', nullable: true })
  client_event_id: string | null;

  @Column({ type: 'varchar', length: 40 })
  type: string;

  @Column({ type: 'jsonb' })
  payload: Record<string, unknown>;

  @Column({ name: 'created_by', type: 'int', nullable: true })
  created_by: number | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by' })
  creator: User | null;

  @CreateDateColumn({ type: 'timestamp' })
  created_at: Date;

  @Column({ type: 'timestamp', nullable: true })
  voided_at: Date | null;

  @Column({ name: 'voided_by', type: 'int', nullable: true })
  voided_by: number | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'voided_by' })
  voider: User | null;

  @Column({ type: 'text', nullable: true })
  void_reason: string | null;
}

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { MatchSport } from './match.entity';

@Entity('tournaments')
export class Tournament {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  short_name: string | null;

  @Column({
    type: 'enum',
    enum: ['cricket', 'football'],
  })
  sport: MatchSport;

  @Column({ type: 'varchar', length: 30, nullable: true })
  format: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  season: string | null;

  @Column({ type: 'date', nullable: true })
  start_date: string | null;

  @Column({ type: 'date', nullable: true })
  end_date: string | null;

  @CreateDateColumn({ type: 'timestamp' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamp' })
  updated_at: Date;
}

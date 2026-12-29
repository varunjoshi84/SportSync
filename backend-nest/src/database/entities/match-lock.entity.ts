import {
  Entity,
  PrimaryColumn,
  Column,
  OneToOne,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { Match } from './match.entity';
import { User } from './user.entity';

@Entity('match_locks')
export class MatchLock {
  @PrimaryColumn({ name: 'match_id', type: 'int' })
  match_id: number;

  @OneToOne(() => Match, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'match_id' })
  match: Match;

  @Column({ name: 'user_id', type: 'int' })
  user_id: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  @Column({ type: 'timestamp' })
  acquired_at: Date;

  @Column({ type: 'timestamp' })
  heartbeat_at: Date;
}

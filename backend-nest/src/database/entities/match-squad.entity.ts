import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
} from 'typeorm';
import { Match } from './match.entity';
import { Player } from './player.entity';

export enum TeamSide {
  TEAM1 = 'team1',
  TEAM2 = 'team2',
}

@Entity('match_squads')
@Unique(['match_id', 'player_id'])
export class MatchSquad {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'match_id' })
  match_id: number;

  @ManyToOne(() => Match, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'match_id' })
  match: Match;

  @Column({ name: 'player_id' })
  player_id: number;

  @ManyToOne(() => Player, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'player_id' })
  player: Player;

  @Column({
    type: 'enum',
    enum: TeamSide,
  })
  team_side: TeamSide;

  @Column({ type: 'boolean', default: false })
  is_playing_xi: boolean;

  @Column({ type: 'int', nullable: true })
  batting_order: number | null;

  @Column({ type: 'boolean', default: false })
  is_captain: boolean;

  @Column({ type: 'boolean', default: false })
  is_wicketkeeper: boolean;

  @CreateDateColumn({ type: 'timestamp' })
  created_at: Date;
}

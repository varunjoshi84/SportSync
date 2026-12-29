import 'reflect-metadata';
import * as dotenv from 'dotenv';
import { DataSource } from 'typeorm';
import { User } from './entities/user.entity';
import { Match } from './entities/match.entity';
import { Player } from './entities/player.entity';
import { Favorite } from './entities/favorite.entity';
import { News } from './entities/news.entity';
import { Feedback } from './entities/feedback.entity';
import { Subscription } from './entities/subscription.entity';
import { Tournament } from './entities/tournament.entity';
import { Venue } from './entities/venue.entity';
import { MatchOfficial } from './entities/match-official.entity';
import { MatchSquad } from './entities/match-squad.entity';
import { MatchToss } from './entities/match-toss.entity';
import { Innings } from './entities/innings.entity';
import { MatchEvent } from './entities/match-event.entity';
import { MatchLock } from './entities/match-lock.entity';

dotenv.config();

const isSsl =
  process.env.DB_SSL === 'true' ||
  Boolean(process.env.DB_HOST?.includes('supabase.com')) ||
  Boolean(process.env.DB_HOST?.includes('supabase.co'));

export const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT ?? '5432', 10) || 5432,
  username: process.env.DB_USERNAME || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
  database: process.env.DB_DATABASE || 'sport_sync',
  entities: [
    User,
    Match,
    Player,
    Favorite,
    News,
    Feedback,
    Subscription,
    Tournament,
    Venue,
    MatchOfficial,
    MatchSquad,
    MatchToss,
    Innings,
    MatchEvent,
    MatchLock,
  ],
  migrations: [__dirname + '/migrations/*.{ts,js}'],
  ssl: isSsl ? { rejectUnauthorized: false } : false,
  synchronize: false,
});

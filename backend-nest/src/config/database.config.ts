import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { User } from '../database/entities/user.entity';
import { Match } from '../database/entities/match.entity';
import { Player } from '../database/entities/player.entity';
import { Favorite } from '../database/entities/favorite.entity';
import { News } from '../database/entities/news.entity';
import { Feedback } from '../database/entities/feedback.entity';
import { Subscription } from '../database/entities/subscription.entity';
import { Tournament } from '../database/entities/tournament.entity';
import { Venue } from '../database/entities/venue.entity';
import { MatchOfficial } from '../database/entities/match-official.entity';
import { MatchSquad } from '../database/entities/match-squad.entity';
import { MatchToss } from '../database/entities/match-toss.entity';
import { Innings } from '../database/entities/innings.entity';
import { MatchEvent } from '../database/entities/match-event.entity';
import { MatchLock } from '../database/entities/match-lock.entity';

export const getDatabaseConfig = (): TypeOrmModuleOptions => {
  const isSsl = process.env.DB_SSL === 'true' || process.env.DB_HOST?.includes('supabase.com') || process.env.DB_HOST?.includes('supabase.co');

  return {
    type: 'postgres',
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT, 10) || 5432,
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
    migrations: ['dist/database/migrations/*.js'],
    ssl: isSsl ? { rejectUnauthorized: false } : false,
    extra: {
      connectionTimeoutMillis: 30000, // 30s connection timeout for slow networks
      query_timeout: 30000,
      statement_timeout: 30000,
      keepalives: 1,
      keepalives_idle: 30,
    },
    synchronize: false,
    logging: false,
  };
};

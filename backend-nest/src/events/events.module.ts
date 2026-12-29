import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Match } from '../database/entities/match.entity';
import { MatchEvent } from '../database/entities/match-event.entity';
import { MatchLock } from '../database/entities/match-lock.entity';
import { Player } from '../database/entities/player.entity';
import { MatchSquad } from '../database/entities/match-squad.entity';
import { MatchToss } from '../database/entities/match-toss.entity';
import { EventsService } from './events.service';
import { MatchLockService } from './match-lock.service';
import { MatchSetupService } from './match-setup.service';
import { EventsController } from './events.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([Match, MatchEvent, MatchLock, Player, MatchSquad, MatchToss]),
  ],
  controllers: [EventsController],
  providers: [EventsService, MatchLockService, MatchSetupService],
  exports: [EventsService, MatchLockService, MatchSetupService],
})
export class EventsModule {}

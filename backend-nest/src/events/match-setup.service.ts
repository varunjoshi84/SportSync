import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import { Match, MatchSport } from '../database/entities/match.entity';
import { Player } from '../database/entities/player.entity';
import { MatchSquad, TeamSide } from '../database/entities/match-squad.entity';
import { MatchToss, TossDecision } from '../database/entities/match-toss.entity';
import { MatchEvent } from '../database/entities/match-event.entity';
import { MatchLockService } from './match-lock.service';
import { EventsService } from './events.service';
import { foldCricketEvents } from './cricket-state';
import { SetPlayingXiDto } from './dto/set-playing-xi.dto';
import { SetTossDto } from './dto/set-toss.dto';
import { SetOpeningDto } from './dto/set-opening.dto';

@Injectable()
export class MatchSetupService {
  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly matchLockService: MatchLockService,
    private readonly eventsService: EventsService,
  ) {}

  async setPlayingXi(
    matchId: number,
    userId: number,
    dto: SetPlayingXiDto,
  ): Promise<{ side: TeamSide; squad: MatchSquad[] }> {
    return this.dataSource.transaction(async (manager) => {
      const match = await this.lockMatchAndAssertScorer(manager, matchId, userId);

      const playStarted = await this.hasPlayStartedInTx(manager, match);
      if (playStarted) {
        throw new ConflictException(
          'Playing XI cannot be edited after play has started. Use substitution or retired_hurt events instead.',
        );
      }

      const playerIds = dto.players.map((p) => p.player_id);
      const uniqueIds = new Set(playerIds);
      if (uniqueIds.size !== playerIds.length) {
        throw new BadRequestException('Duplicate player_id entries in playing XI payload.');
      }

      const dbPlayers = await manager.getRepository(Player).find({
        where: { match_id: matchId, id: In(playerIds) },
      });
      const playerMap = new Map(dbPlayers.map((p) => [p.id, p]));

      const expectedTeamName = dto.side === TeamSide.TEAM1 ? match.team1 : match.team2;
      for (const item of dto.players) {
        const player = playerMap.get(item.player_id);
        if (!player) {
          throw new BadRequestException(
            `Player #${item.player_id} does not belong to match ${matchId}. Add the player to the match first.`,
          );
        }
        if (player.team !== expectedTeamName) {
          throw new BadRequestException(
            `Player ${player.name} (#${player.id}) belongs to "${player.team}", not "${expectedTeamName}" (${dto.side}).`,
          );
        }
      }

      const starters = dto.players.filter((p) => p.is_playing_xi !== false);
      if (starters.length !== 11) {
        const label = match.sport === MatchSport.CRICKET ? 'Cricket playing XI' : 'Football starting XI';
        throw new BadRequestException(
          `${label} must have exactly 11 starting players (received ${starters.length}).`,
        );
      }

      const captains = dto.players.filter((p) => p.is_captain === true);
      if (captains.length > 1) {
        throw new BadRequestException(
          `At most one captain can be selected per side (received ${captains.length}).`,
        );
      }

      const keepers = dto.players.filter((p) => p.is_wicketkeeper === true);
      if (keepers.length > 1) {
        throw new BadRequestException(
          `At most one wicketkeeper can be selected per side (received ${keepers.length}).`,
        );
      }

      const orders = starters
        .map((p) => p.batting_order)
        .filter((o): o is number => o !== undefined);
      if (orders.length > 0) {
        if (orders.length !== starters.length) {
          throw new BadRequestException(
            'If batting_order is provided, every starting XI player must have a batting_order (1..11).',
          );
        }
        const sorted = [...orders].sort((a, b) => a - b);
        for (let i = 0; i < sorted.length; i += 1) {
          if (sorted[i] !== i + 1) {
            throw new BadRequestException(
              'Batting order must be 1..11 with no gaps or duplicates.',
            );
          }
        }
      }

      const squadRepo = manager.getRepository(MatchSquad);
      await squadRepo.delete({ match_id: matchId, team_side: dto.side });

      const rows = dto.players.map((item) =>
        squadRepo.create({
          match_id: matchId,
          player_id: item.player_id,
          team_side: dto.side,
          is_playing_xi: item.is_playing_xi !== false,
          batting_order: item.batting_order ?? null,
          is_captain: item.is_captain ?? false,
          is_wicketkeeper: item.is_wicketkeeper ?? false,
        }),
      );
      const saved = await squadRepo.save(rows);
      return { side: dto.side, squad: saved };
    });
  }

  async setToss(
    matchId: number,
    userId: number,
    dto: SetTossDto,
  ): Promise<MatchToss> {
    return this.dataSource.transaction(async (manager) => {
      const match = await this.lockMatchAndAssertScorer(manager, matchId, userId);

      const playStarted = await this.hasPlayStartedInTx(manager, match);
      if (playStarted) {
        throw new ConflictException(
          'Toss cannot be set or changed after play has started.',
        );
      }

      if (match.sport === MatchSport.CRICKET) {
        if (dto.decision !== TossDecision.BAT && dto.decision !== TossDecision.BOWL) {
          throw new BadRequestException(
            'Cricket toss decision must be "bat" or "bowl".',
          );
        }
      } else {
        if (dto.decision !== TossDecision.KICKOFF && dto.decision !== TossDecision.SIDE) {
          throw new BadRequestException(
            'Football toss decision must be "kickoff" or "side".',
          );
        }
      }

      const tossRepo = manager.getRepository(MatchToss);
      const existing = await tossRepo.findOne({ where: { match_id: matchId } });
      if (existing) {
        existing.won_by_side = dto.won_by_side;
        existing.decision = dto.decision;
        return tossRepo.save(existing);
      }

      const created = tossRepo.create({
        match_id: matchId,
        won_by_side: dto.won_by_side,
        decision: dto.decision,
      });
      return tossRepo.save(created);
    });
  }

  async setOpening(
    matchId: number,
    userId: number,
    dto: SetOpeningDto,
  ) {
    if (dto.striker_id === dto.non_striker_id) {
      throw new BadRequestException(
        'Striker and non-striker must be different players.',
      );
    }

    const prep = await this.dataSource.transaction(async (manager) => {
      const match = await this.lockMatchAndAssertScorer(manager, matchId, userId);

      if (match.sport !== MatchSport.CRICKET) {
        throw new BadRequestException(
          'Opening striker/non-striker/bowler setup applies only to cricket matches.',
        );
      }

      const activeEvents = await manager.getRepository(MatchEvent).find({
        where: { match_id: matchId, voided_at: IsNull() },
        order: { seq: 'ASC' },
      });
      const currentState = foldCricketEvents(activeEvents, {
        defaultOversLimit: match.overs_limit ?? null,
      });

      const inningsNumber = dto.innings_number ?? currentState.currentInningsNumber ?? 1;
      const existingInnings = currentState.innings[inningsNumber];

      if (existingInnings?.isCompleted) {
        throw new ConflictException(
          `Innings ${inningsNumber} is already completed. Select the next innings number.`,
        );
      }

      if (
        existingInnings &&
        !existingInnings.needsSetup &&
        (existingInnings.legalBalls > 0 || existingInnings.runs > 0)
      ) {
        throw new ConflictException(
          `Opening players are already set and innings ${inningsNumber} is in progress.`,
        );
      }

      let battingSide: TeamSide | undefined = dto.batting_side;
      if (!battingSide && existingInnings) {
        battingSide = existingInnings.battingSide === 'team1' ? TeamSide.TEAM1 : TeamSide.TEAM2;
      }
      if (!battingSide) {
        const toss = await manager.getRepository(MatchToss).findOne({
          where: { match_id: matchId },
        });
        if (toss) {
          const firstBattingSide =
            toss.decision === TossDecision.BAT
              ? toss.won_by_side
              : toss.won_by_side === TeamSide.TEAM1
                ? TeamSide.TEAM2
                : TeamSide.TEAM1;
          battingSide =
            inningsNumber % 2 === 1
              ? firstBattingSide
              : firstBattingSide === TeamSide.TEAM1
                ? TeamSide.TEAM2
                : TeamSide.TEAM1;
        }
      }
      if (!battingSide) {
        throw new BadRequestException(
          'batting_side is required when toss has not been recorded.',
        );
      }

      const bowlingSide =
        battingSide === TeamSide.TEAM1 ? TeamSide.TEAM2 : TeamSide.TEAM1;

      const squadRepo = manager.getRepository(MatchSquad);
      const playerRepo = manager.getRepository(Player);

      const checkXi = async (
        playerId: number,
        expectedSide: TeamSide,
        roleLabel: string,
      ): Promise<Player> => {
        const player = await playerRepo.findOne({
          where: { id: playerId, match_id: matchId },
        });
        if (!player) {
          throw new BadRequestException(
            `${roleLabel} (player #${playerId}) does not exist in match ${matchId}.`,
          );
        }
        const entry = await squadRepo.findOne({
          where: { match_id: matchId, player_id: playerId, is_playing_xi: true },
        });
        if (!entry) {
          throw new BadRequestException(
            `${roleLabel} (${player.name}, #${playerId}) must be in the playing XI for match ${matchId}.`,
          );
        }
        if (entry.team_side !== expectedSide) {
          throw new BadRequestException(
            `${roleLabel} (${player.name}, #${playerId}) belongs to ${entry.team_side}, but must be in the playing XI for ${expectedSide}.`,
          );
        }
        return player;
      };

      const striker = await checkXi(dto.striker_id, battingSide, 'Striker');
      const nonStriker = await checkXi(dto.non_striker_id, battingSide, 'Non-striker');
      const bowler = await checkXi(dto.bowler_id, bowlingSide, 'Bowler');

      if (existingInnings?.batters[String(striker.id)]?.isOut) {
        throw new ConflictException(`Striker ${striker.name} is already out in innings ${inningsNumber}.`);
      }
      if (existingInnings?.batters[String(nonStriker.id)]?.isOut) {
        throw new ConflictException(`Non-striker ${nonStriker.name} is already out in innings ${inningsNumber}.`);
      }

      return {
        inningsNumber,
        battingSide,
        bowlingSide,
        oversLimit: match.overs_limit ?? undefined,
        striker,
        nonStriker,
        bowler,
      };
    });

    return this.eventsService.appendEvent({
      matchId,
      period: prep.inningsNumber,
      type: 'opening',
      clientEventId: dto.client_event_id ?? null,
      createdBy: userId,
      requireLock: true,
      validateRules: false,
      payload: {
        inningsNumber: prep.inningsNumber,
        battingSide: prep.battingSide,
        bowlingSide: prep.bowlingSide,
        strikerId: prep.striker.id,
        strikerName: prep.striker.name,
        nonStrikerId: prep.nonStriker.id,
        nonStrikerName: prep.nonStriker.name,
        bowlerId: prep.bowler.id,
        bowlerName: prep.bowler.name,
        ...(prep.oversLimit ? { oversLimit: prep.oversLimit } : {}),
      },
    });
  }

  private async lockMatchAndAssertScorer(
    manager: EntityManager,
    matchId: number,
    userId: number,
  ): Promise<Match> {
    const match = await manager
      .getRepository(Match)
      .createQueryBuilder('m')
      .setLock('pessimistic_write')
      .where('m.id = :id', { id: matchId })
      .getOne();

    if (!match) {
      throw new NotFoundException(`Match ${matchId} not found`);
    }

    await this.matchLockService.assertActiveLockInTx(manager, matchId, userId);
    return match;
  }

  private async hasPlayStartedInTx(
    manager: EntityManager,
    match: Match,
  ): Promise<boolean> {
    const playTypes =
      match.sport === MatchSport.CRICKET
        ? ['delivery']
        : ['period_start', 'goal', 'card', 'substitution'];

    const count = await manager.getRepository(MatchEvent).count({
      where: {
        match_id: match.id,
        voided_at: IsNull(),
        type: In(playTypes),
      },
    });
    return count > 0;
  }
}
